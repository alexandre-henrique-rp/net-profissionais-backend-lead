import { Injectable, Logger } from '@nestjs/common';
import { BusinessException } from '../../common/errors/business.exception.js';
import {
  LeadTimelineNoteType,
  Prisma,
  type LeadTemperature,
  type TenantLeadStatus,
} from '../../generated/prisma/client.js';
import {
  tenantLeadInclude,
  toTenantLeadResponse,
  type TenantLeadResponse,
} from '../../leads/leads.mapper.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { normalizeCnpj } from '../../common/text/cnpj.js';
import { searchCnaesSemantically } from './cnae-search.js';
import { CnpjApiClient } from './cnpj-api.client.js';
import {
  buildMinimalCandidate,
  hasHeavyMultiCityCnaeCombination,
  mapCnpjApiRecordToCandidate,
} from './cnpj-api.mapper.js';
import {
  ALLOWED_CNPJ_FILTERS,
  type CnpjApiCityItem,
  type CnpjApiCnaeItem,
  type CnpjApiFilters,
  type CnpjApiLegalNatureItem,
  type CnpjApiQuotaInfo,
  type CnpjApiSituationItem,
  type CnpjApiStateItem,
  type CnpjCaptureBatchImportResult,
  type CnpjCaptureCandidate,
  type CnpjCaptureImportItemFailed,
  type CnpjCaptureImportItemSkipped,
  type CnpjCaptureImportResult,
  type CnpjCaptureLookupResponse,
  type CnpjCaptureSearchResult,
  type CnpjCaptureStatusResponse,
} from './cnpj-api.types.js';
import {
  extractPostFilterCriteria,
  matchesPostFilter,
} from './cnpj-post-filter.js';
import type {
  CnpjCaptureFiltersDto,
  ImportBatchCnpjCaptureDto,
  ImportCnpjCaptureDto,
  SearchCnpjCaptureDto,
} from './dto/cnpj-capture.dto.js';

const ENRICH_CONCURRENCY = 5;
const MULTI_CNAE_CONCURRENCY = 3;
const MAX_MULTI_CNAE_COMBINATIONS = 10;
const MAX_BATCH_PAGES = 10;

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function splitCsvValues(value?: string): string[] {
  if (!value) return [];
  return Array.from(
    new Set(
      value
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean),
    ),
  );
}

/**
 * Expande filtros com múltiplos CNAEs e/ou `termo` (Razão Social OU Nome Fantasia)
 * em combinações aceitas pela API atual (1 código por parâmetro de atividade e
 * `razao_social` / `nome_fantasia` separados).
 */
function expandSearchFilters(
  filters: CnpjApiFilters,
  rawTermo?: string,
): {
  expanded: CnpjApiFilters[];
  usedTermo: boolean;
  usedMultiCnae: boolean;
  usedMultiCep: boolean;
} {
  const primaries = splitCsvValues(filters.atividade_principal_id);
  const secondaries = splitCsvValues(filters.atividade_secundaria_id);
  const anyActivities = splitCsvValues(filters.atividade_id);
  const ceps = splitCsvValues(filters.cep);
  const usedMultiCnae =
    primaries.length > 1 || secondaries.length > 1 || anyActivities.length > 1;
  const usedMultiCep = ceps.length > 1;

  const canExpandTermo =
    Boolean(rawTermo?.trim()) &&
    !filters.razao_social?.trim() &&
    !filters.nome_fantasia?.trim();

  const terms = canExpandTermo ? splitCsvValues(rawTermo) : [];
  if (canExpandTermo) {
    for (const term of terms) {
      if (term.length < 3) {
        throw new BusinessException(
          422,
          'CNPJ_TERM_TOO_SHORT',
          'Cada termo de razão social ou nome fantasia deve ter pelo menos 3 caracteres.',
        );
      }
    }
  }

  const pList = primaries.length > 0 ? primaries : [undefined];
  const sList = secondaries.length > 0 ? secondaries : [undefined];
  const aList = anyActivities.length > 0 ? anyActivities : [undefined];
  const cepList = ceps.length > 0 ? ceps : [undefined];
  const termFactor = terms.length > 0 ? terms.length * 2 : 1;
  const totalCombinations =
    pList.length * sList.length * aList.length * cepList.length * termFactor;

  if (!usedMultiCnae && !usedMultiCep && terms.length === 0) {
    return {
      expanded: [filters],
      usedTermo: false,
      usedMultiCnae: false,
      usedMultiCep: false,
    };
  }

  if (totalCombinations > MAX_MULTI_CNAE_COMBINATIONS) {
    throw new BusinessException(
      422,
      'CNPJ_TOO_MANY_CNAE_COMBINATIONS',
      `Selecione no máximo ${MAX_MULTI_CNAE_COMBINATIONS} combinações de CNAEs/CEPs/termos por busca (a API atual consulta um filtro por vez).`,
    );
  }

  const baseCombinations: CnpjApiFilters[] = [];
  for (const p of pList) {
    for (const s of sList) {
      for (const a of aList) {
        for (const cep of cepList) {
          const next: CnpjApiFilters = { ...filters };
          if (p) next.atividade_principal_id = p;
          else delete next.atividade_principal_id;
          if (s) next.atividade_secundaria_id = s;
          else delete next.atividade_secundaria_id;
          if (a) next.atividade_id = a;
          else delete next.atividade_id;
          if (cep) next.cep = cep;
          else delete next.cep;
          baseCombinations.push(next);
        }
      }
    }
  }

  if (terms.length === 0) {
    return {
      expanded: baseCombinations,
      usedTermo: false,
      usedMultiCnae,
      usedMultiCep,
    };
  }

  const expanded: CnpjApiFilters[] = [];
  for (const combo of baseCombinations) {
    for (const term of terms) {
      expanded.push({ ...combo, razao_social: term });
      expanded.push({ ...combo, nome_fantasia: term });
    }
  }

  return { expanded, usedTermo: true, usedMultiCnae, usedMultiCep };
}

function extractFilters(dto: CnpjCaptureFiltersDto): CnpjApiFilters {
  const filters: CnpjApiFilters = {};

  for (const key of ALLOWED_CNPJ_FILTERS) {
    const value = dto[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      filters[key] = value.trim();
    }
  }

  return filters;
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = Array.from<R>({ length: items.length });
  let cursor = 0;

  async function run(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index]);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => run(),
  );
  await Promise.all(workers);
  return results;
}

/**
 * Orquestra a captura de leads via API própria de CNPJ:
 * status/cota, consulta individual com ETag/304, busca paginada por cursor e
 * importação individual ou em lote para o Pool de Leads do tenant.
 */
@Injectable()
export class CnpjCaptureService {
  private readonly logger = new Logger(CnpjCaptureService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: CnpjApiClient,
  ) {}

  async getStatus(): Promise<CnpjCaptureStatusResponse> {
    const health = await this.client.getHealth();
    return {
      enabled: this.client.isEnabled(),
      baseUrl: this.client.getBaseUrl(),
      quota: this.client.getLastQuota(),
      health,
    };
  }

  listStates(nome?: string): Promise<CnpjApiStateItem[]> {
    return this.client.listStates(nome);
  }

  listCities(options: {
    estado_id?: string;
    nome?: string;
  }): Promise<CnpjApiCityItem[]> {
    return this.client.listCities(options);
  }

  async listCnaes(options: {
    q?: string;
    prefixo?: string;
    nome?: string;
    limit?: number;
  }): Promise<CnpjApiCnaeItem[]> {
    const term = options.q ?? options.prefixo ?? options.nome ?? '';
    const limit = options.limit ?? 60;

    try {
      const catalog = await this.client.listCnaes();
      return searchCnaesSemantically(catalog, term, limit);
    } catch (error) {
      if (error instanceof BusinessException && error.getStatus() === 422) {
        return this.client.listCnaes({
          prefixo: options.prefixo,
          nome: options.nome ?? options.q,
        });
      }
      throw error;
    }
  }

  async listLegalNatures(options: {
    q?: string;
    nome?: string;
  }): Promise<CnpjApiLegalNatureItem[]> {
    const term = normalizeSearchText(options.q ?? options.nome ?? '');
    const catalog = await this.client.listLegalNatures();
    if (!term) return catalog;

    return catalog.filter((item) => {
      const id = normalizeSearchText(item.id);
      const desc = normalizeSearchText(item.descricao);
      return id.includes(term) || desc.includes(term);
    });
  }

  listSituations(): Promise<CnpjApiSituationItem[]> {
    return this.client.listSituations();
  }

  async lookupSingle(
    tenantId: string,
    rawCnpj: string,
  ): Promise<CnpjCaptureLookupResponse> {
    const cnpj = normalizeCnpj(rawCnpj);
    if (!cnpj) {
      throw new BusinessException(
        400,
        'INVALID_CNPJ',
        'Informe um CNPJ válido com 14 dígitos.',
      );
    }

    const result = await this.client.getCnpj(cnpj);
    if (!result) {
      throw new BusinessException(
        404,
        'CNPJ_NOT_FOUND',
        'CNPJ não encontrado na base da Receita Federal.',
      );
    }

    const existing = await this.findExistingPoolCnpjs(tenantId, [cnpj]);

    return {
      item: mapCnpjApiRecordToCandidate(result.record, {
        alreadyInPool: existing.has(cnpj),
        cached304: result.cached304,
        fallbackCnpj: cnpj,
      }),
      quota: result.quota,
    };
  }

  async search(
    tenantId: string,
    dto: SearchCnpjCaptureDto,
  ): Promise<CnpjCaptureSearchResult> {
    const filters = extractFilters(dto);
    const { criteria: postCriteria, activeLabels: postFilterLabels } =
      extractPostFilterCriteria(dto);
    const hasPostFilters = postFilterLabels.length > 0;
    const warnings: string[] = [];

    if (
      hasPostFilters &&
      Object.keys(filters).length === 0 &&
      !dto.termo?.trim()
    ) {
      throw new BusinessException(
        422,
        'CNPJ_FILTER_REQUIRED',
        'Para usar filtros adicionais (bairro, DDD, capital social, MEI/Simples ou contato), combine com pelo menos um filtro base (ex.: Estado, Município, CNAE ou Situação Cadastral).',
      );
    }

    if (hasHeavyMultiCityCnaeCombination(filters)) {
      warnings.push(
        'Atenção: combinar várias cidades com CNAE pode ultrapassar o tempo limite de 8 segundos (erro 503). Se ocorrer, filtre por uma cidade por vez ou use o estado (UF) com CNAE principal.',
      );
    }

    const {
      expanded: expandedFilters,
      usedTermo,
      usedMultiCnae,
      usedMultiCep,
    } = expandSearchFilters(filters, dto.termo);
    const pageLimit = dto.limite ?? 20;
    let rawCnpjs: string[] = [];
    let pagination: CnpjCaptureSearchResult['pagination'];
    let filtersApplied: Record<string, string> = {
      ...(filters as Record<string, string>),
      ...(usedTermo && dto.termo?.trim() ? { termo: dto.termo.trim() } : {}),
    };
    let searchQuota: CnpjApiQuotaInfo;

    if (expandedFilters.length === 1) {
      const singleResult = await this.client.searchCnpjs(expandedFilters[0], {
        limite: pageLimit,
        cursor: dto.cursor,
      });
      rawCnpjs = singleResult.response.data ?? [];
      pagination = singleResult.response.paginacao;
      filtersApplied =
        singleResult.response.filtros_aplicados ?? filtersApplied;
      searchQuota = singleResult.quota;
    } else {
      const reasons: string[] = [];
      if (usedMultiCnae) reasons.push('múltiplos CNAEs');
      if (usedMultiCep) reasons.push('múltiplos CEPs');
      if (usedTermo) reasons.push('busca unificada em razão social + nome fantasia');
      warnings.push(
        `A API de CNPJ atual não combina ${reasons.join(' e ')} numa única chamada; agregamos ${expandedFilters.length} buscas e removemos duplicidades nesta página (paginação por cursor fica disponível em consultas simples).`,
      );

      const responses = await mapWithConcurrency(
        expandedFilters,
        MULTI_CNAE_CONCURRENCY,
        (combination) =>
          this.client.searchCnpjs(combination, { limite: pageLimit }),
      );

      const uniqueCnpjs: string[] = [];
      const seen = new Set<string>();
      let totalSum = 0;
      let totalLimited = false;
      searchQuota = responses[responses.length - 1].quota;

      for (const entry of responses) {
        searchQuota = entry.quota;
        totalSum += entry.response.paginacao?.total ?? 0;
        if (entry.response.paginacao?.total_limitado) {
          totalLimited = true;
        }
        for (const item of entry.response.data ?? []) {
          const normalized = normalizeCnpj(item);
          if (normalized && !seen.has(normalized)) {
            seen.add(normalized);
            uniqueCnpjs.push(normalized);
          }
        }
      }

      rawCnpjs = uniqueCnpjs.slice(0, pageLimit);
      pagination = {
        limite: pageLimit,
        total: totalSum,
        total_limitado: totalLimited || uniqueCnpjs.length > pageLimit,
        tem_proxima_pagina: false,
        tem_pagina_anterior: false,
        cursor_consulta_atual: null,
        cursor_pagina_atual: null,
        proximo_cursor: null,
        cursor_anterior: null,
      };
    }

    const cnpjs = rawCnpjs
      .map((value) => normalizeCnpj(value))
      .filter((value): value is string => value !== null);

    const existingSet = await this.findExistingPoolCnpjs(tenantId, cnpjs);
    let latestQuota: CnpjApiQuotaInfo = searchQuota;

    const shouldEnrich = hasPostFilters || dto.enrich !== false;
    const enrichedItems: CnpjCaptureCandidate[] = shouldEnrich
      ? await mapWithConcurrency(cnpjs, ENRICH_CONCURRENCY, async (cnpj) => {
          try {
            const enriched = await this.client.getCnpj(cnpj);
            if (!enriched) {
              return buildMinimalCandidate(cnpj, existingSet.has(cnpj));
            }
            latestQuota = enriched.quota;
            return mapCnpjApiRecordToCandidate(enriched.record, {
              alreadyInPool: existingSet.has(cnpj),
              cached304: enriched.cached304,
              fallbackCnpj: cnpj,
            });
          } catch (error) {
            this.logger.warn(
              `Falha ao enriquecer CNPJ ${cnpj} na busca: ${(error as Error).message}`,
            );
            return buildMinimalCandidate(cnpj, existingSet.has(cnpj));
          }
        })
      : cnpjs.map((cnpj) => buildMinimalCandidate(cnpj, existingSet.has(cnpj)));

    const items = hasPostFilters
      ? enrichedItems.filter((item) => matchesPostFilter(item, postCriteria))
      : enrichedItems;

    if (hasPostFilters) {
      warnings.push(
        `Filtros aplicados após consulta na API (${postFilterLabels.join(', ')}): exibindo ${items.length} de ${enrichedItems.length} empresa(s) desta página que atendem aos critérios.`,
      );
    }

    return {
      items,
      pagination,
      filtersApplied,
      quota: latestQuota,
      warnings,
    };
  }

  async importCnpjs(
    tenantId: string,
    userId: string,
    dto: ImportCnpjCaptureDto,
  ): Promise<CnpjCaptureImportResult> {
    const normalizedUnique: string[] = [];
    const seen = new Set<string>();
    const skipped: CnpjCaptureImportItemSkipped[] = [];
    const failed: CnpjCaptureImportItemFailed[] = [];

    for (const raw of dto.cnpjs) {
      const normalized = normalizeCnpj(raw);
      if (!normalized) {
        failed.push({ cnpj: raw, reason: 'CNPJ inválido (precisa de 14 dígitos).' });
        continue;
      }
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      normalizedUnique.push(normalized);
    }

    if (normalizedUnique.length === 0) {
      return {
        importedCount: 0,
        skippedCount: skipped.length,
        failedCount: failed.length,
        items: [],
        skipped,
        failed,
      };
    }

    const firstStage = await this.prisma.stage.findFirst({
      where: { tenantId, ownerId: null, isActive: true },
      orderBy: { position: 'asc' },
      select: { id: true },
    });

    if (!firstStage) {
      throw new BusinessException(
        422,
        'STAGE_NOT_FOUND',
        'Nenhuma etapa ativa encontrada no funil da corporação.',
      );
    }

    const existingSet = await this.findExistingPoolCnpjs(
      tenantId,
      normalizedUnique,
    );
    const items: TenantLeadResponse[] = [];
    const customSector = dto.custom_sector?.trim() || null;
    const temperature: LeadTemperature = dto.temperature ?? 'MORNO';

    for (const cnpj of normalizedUnique) {
      if (existingSet.has(cnpj)) {
        skipped.push({
          cnpj,
          reason: 'CNPJ já cadastrado neste tenant.',
        });
        continue;
      }

      let candidate: CnpjCaptureCandidate;
      try {
        const lookup = await this.client.getCnpj(cnpj);
        if (!lookup) {
          failed.push({
            cnpj,
            reason: 'CNPJ não encontrado na API.',
          });
          continue;
        }
        candidate = mapCnpjApiRecordToCandidate(lookup.record, {
          alreadyInPool: false,
          cached304: lookup.cached304,
          fallbackCnpj: cnpj,
        });
      } catch (error) {
        failed.push({
          cnpj,
          reason:
            error instanceof Error
              ? error.message
              : 'Falha ao consultar CNPJ na API.',
        });
        continue;
      }

      try {
        const created = await this.prisma.$transaction(async (tx) => {
          const existingLead = await tx.lead.findUnique({
            where: { cnpj },
            select: { id: true },
          });

          let leadId: string;

          if (existingLead) {
            const alreadyInTenant = await tx.tenantLead.findUnique({
              where: {
                tenantId_leadId: { tenantId, leadId: existingLead.id },
              },
              select: { id: true },
            });

            if (alreadyInTenant) {
              return { skippedReason: 'CNPJ já cadastrado neste tenant.' };
            }

            leadId = existingLead.id;
          } else {
            const createdLead = await tx.lead.create({
              data: {
                personType: 'PJ',
                cnpj,
                companyName: candidate.companyName ?? `Empresa ${cnpj}`,
                tradeName: candidate.tradeName,
                primaryCnae: candidate.primaryCnae,
                cnaeDescription: candidate.cnaeDescription,
                capitalSocial: candidate.capitalSocial,
                postalCode: candidate.postalCode,
                street: candidate.street,
                number: candidate.number,
                complement: candidate.complement,
                neighborhood: candidate.neighborhood,
                city: candidate.city,
                state: candidate.state,
                sector: candidate.sector,
                companySize: candidate.companySize,
                temperature,
              },
            });
            leadId = createdLead.id;
          }

          const existingContactsCount = await tx.leadContact.count({
            where: { tenantId, leadId },
          });

          if (existingContactsCount === 0) {
            const contactRows: Prisma.LeadContactCreateManyInput[] = [];

            if (candidate.phone1 || candidate.email) {
              contactRows.push({
                tenantId,
                leadId,
                name: candidate.tradeName ?? candidate.companyName ?? 'Contato Principal',
                role: 'Empresa',
                phone: candidate.phone1,
                email: candidate.email,
                isPrimary: true,
                isDecisionMaker: candidate.socios.length === 0,
              });
            }

            for (const socio of candidate.socios.slice(0, 5)) {
              contactRows.push({
                tenantId,
                leadId,
                name: socio.name,
                role: socio.role ?? 'Sócio',
                isPrimary: contactRows.length === 0,
                isDecisionMaker: true,
              });
            }

            if (contactRows.length > 0) {
              await tx.leadContact.createMany({ data: contactRows });
            }
          }

          const tenantLead = await tx.tenantLead.create({
            data: {
              tenantId,
              leadId,
              stageId: firstStage.id,
              creatorUserId: userId,
              status: 'AVAILABLE' as TenantLeadStatus,
              customSector,
            },
            include: tenantLeadInclude(tenantId),
          });

          const details = [
            candidate.situacaoCadastral
              ? `Situação: ${candidate.situacaoCadastral}`
              : null,
            candidate.openingDate ? `Abertura: ${candidate.openingDate}` : null,
            candidate.primaryCnae
              ? `CNAE: ${candidate.primaryCnae}${candidate.cnaeDescription ? ` — ${candidate.cnaeDescription}` : ''}`
              : null,
            candidate.phone2 ? `Telefone secundário: ${candidate.phone2}` : null,
          ]
            .filter(Boolean)
            .join('\n');

          await tx.leadTimelineNote.create({
            data: {
              tenantLeadId: tenantLead.id,
              userId,
              type: LeadTimelineNoteType.NOTE,
              title: 'Lead capturado via API de CNPJ',
              content: details || 'Empresa capturada automaticamente via API de CNPJ.',
            },
          });

          return { tenantLead };
        });

        if ('skippedReason' in created) {
          skipped.push({ cnpj, reason: created.skippedReason as string });
        } else {
          items.push(toTenantLeadResponse(created.tenantLead));
        }
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          skipped.push({ cnpj, reason: 'CNPJ já cadastrado neste tenant.' });
          continue;
        }
        throw error;
      }
    }

    return {
      importedCount: items.length,
      skippedCount: skipped.length,
      failedCount: failed.length,
      items,
      skipped,
      failed,
    };
  }

  /**
   * Percorre páginas via `proximo_cursor` (até 10 páginas por execução) até
   * coletar `max_leads` CNPJs novos para o Pool e os importa.
   */
  async importBatch(
    tenantId: string,
    userId: string,
    dto: ImportBatchCnpjCaptureDto,
  ): Promise<CnpjCaptureBatchImportResult> {
    const filters = extractFilters(dto);
    const { criteria: postCriteria, activeLabels: postFilterLabels } =
      extractPostFilterCriteria(dto);
    const hasPostFilters = postFilterLabels.length > 0;

    if (
      hasPostFilters &&
      Object.keys(filters).length === 0 &&
      !dto.termo?.trim()
    ) {
      throw new BusinessException(
        422,
        'CNPJ_FILTER_REQUIRED',
        'Para usar filtros adicionais (bairro, DDD, capital social, MEI/Simples ou contato), combine com pelo menos um filtro base (ex.: Estado, Município, CNAE ou Situação Cadastral).',
      );
    }

    const { expanded: expandedFilters } = expandSearchFilters(
      filters,
      dto.termo,
    );
    const maxLeads = Math.min(Math.max(dto.max_leads ?? 25, 1), 100);
    const collected: string[] = [];
    const seen = new Set<string>();

    const acceptCnpj = async (cnpj: string): Promise<boolean> => {
      if (!hasPostFilters) return true;
      try {
        const lookup = await this.client.getCnpj(cnpj);
        if (!lookup) return false;
        const candidate = mapCnpjApiRecordToCandidate(lookup.record, {
          alreadyInPool: false,
          cached304: lookup.cached304,
          fallbackCnpj: cnpj,
        });
        return matchesPostFilter(candidate, postCriteria);
      } catch {
        return false;
      }
    };

    let cursor = expandedFilters.length === 1 ? dto.cursor : undefined;
    let pagesVisited = 0;
    let hasMore = false;
    let nextCursor: string | null = null;
    let lastQuota: CnpjApiQuotaInfo | null = null;

    if (expandedFilters.length === 1) {
      while (collected.length < maxLeads && pagesVisited < MAX_BATCH_PAGES) {
        const pageLimit = Math.min(100, Math.max(maxLeads, 25));
        const { response, quota } = await this.client.searchCnpjs(
          expandedFilters[0],
          {
            limite: pageLimit,
            cursor,
          },
        );

        pagesVisited += 1;
        lastQuota = quota;

        const pageCnpjs = (response.data ?? [])
          .map((value) => normalizeCnpj(value))
          .filter((value): value is string => value !== null && !seen.has(value));

        if (pageCnpjs.length > 0) {
          const existingSet = await this.findExistingPoolCnpjs(
            tenantId,
            pageCnpjs,
          );
          for (const cnpj of pageCnpjs) {
            seen.add(cnpj);
            if (!existingSet.has(cnpj) && collected.length < maxLeads) {
              if (await acceptCnpj(cnpj)) {
                collected.push(cnpj);
              }
            }
          }
        }

        hasMore = Boolean(response.paginacao?.tem_proxima_pagina);
        nextCursor = hasMore ? (response.paginacao?.proximo_cursor ?? null) : null;

        if (!hasMore || !nextCursor) {
          break;
        }

        cursor = nextCursor;
      }
    } else {
      for (const combination of expandedFilters) {
        if (collected.length >= maxLeads || pagesVisited >= MAX_BATCH_PAGES) {
          break;
        }
        const pageLimit = Math.min(100, Math.max(maxLeads, 25));
        const { response, quota } = await this.client.searchCnpjs(
          combination,
          { limite: pageLimit },
        );

        pagesVisited += 1;
        lastQuota = quota;

        const pageCnpjs = (response.data ?? [])
          .map((value) => normalizeCnpj(value))
          .filter((value): value is string => value !== null && !seen.has(value));

        if (pageCnpjs.length > 0) {
          const existingSet = await this.findExistingPoolCnpjs(
            tenantId,
            pageCnpjs,
          );
          for (const cnpj of pageCnpjs) {
            seen.add(cnpj);
            if (!existingSet.has(cnpj) && collected.length < maxLeads) {
              if (await acceptCnpj(cnpj)) {
                collected.push(cnpj);
              }
            }
          }
        }
      }
      hasMore = false;
      nextCursor = null;
    }

    const importResult = await this.importCnpjs(tenantId, userId, {
      cnpjs: collected,
      custom_sector: dto.custom_sector,
      temperature: dto.temperature,
    });

    return {
      ...importResult,
      pagesVisited,
      nextCursor,
      hasMore,
      quota: this.client.getLastQuota() ?? lastQuota,
    };
  }

  private async findExistingPoolCnpjs(
    tenantId: string,
    cnpjs: string[],
  ): Promise<Set<string>> {
    if (cnpjs.length === 0) return new Set();

    const rows = await this.prisma.tenantLead.findMany({
      where: {
        tenantId,
        lead: { cnpj: { in: cnpjs } },
      },
      select: {
        lead: { select: { cnpj: true } },
      },
    });

    const result = new Set<string>();
    for (const row of rows) {
      if (row.lead.cnpj) {
        result.add(row.lead.cnpj);
      }
    }
    return result;
  }
}
