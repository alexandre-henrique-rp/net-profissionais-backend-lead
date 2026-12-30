import { deriveSectorFromCnae } from '../../leads/cnae-sector.js';
import { mapCompanySize } from '../brasilapi/cnpj.mapper.js';
import type { CnpjData } from '../brasilapi/cnpj.types.js';
import {
  HEAVY_SP_COMBINATION_FILTERS,
  type CnpjApiFilters,
  type CnpjApiRecord,
  type CnpjCaptureCandidate,
  type CnpjCaptureSocio,
} from './cnpj-api.types.js';

function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toFiniteNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatPhone(
  ddd: string | null | undefined,
  number: string | null | undefined,
): string | null {
  const d = (ddd ?? '').replace(/\D/g, '');
  const n = (number ?? '').replace(/\D/g, '');
  if (!n) return null;
  return d ? `${d}${n}` : n;
}

function mapEstablishmentType(
  value: string | null | undefined,
): 'MATRIZ' | 'FILIAL' | null {
  const cleaned = cleanText(value);
  if (!cleaned) return null;
  const normalized = cleaned
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  if (normalized === 'MATRIZ' || normalized === '1') return 'MATRIZ';
  if (normalized === 'FILIAL' || normalized === '2') return 'FILIAL';
  return null;
}

function mapYesNo(value: string | null | undefined): boolean | null {
  if (!value) return null;
  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  if (normalized === 'SIM' || normalized === 'S') return true;
  if (normalized === 'NAO' || normalized === 'N') return false;
  return null;
}

function mapSocios(record: CnpjApiRecord): CnpjCaptureSocio[] {
  if (!Array.isArray(record.socios)) return [];

  return record.socios.flatMap((socio) => {
    const name = cleanText(socio?.nome);
    if (!name) return [];

    return [
      {
        name,
        role: cleanText(socio?.qualificacao_socio?.descricao),
        ageRange: cleanText(socio?.faixa_etaria),
        entryDate: cleanText(socio?.data_entrada),
      },
    ];
  });
}

/**
 * Converte o payload oficial de `GET /v1/cnpj/{cnpj}` para o formato exibido
 * na tela de captura e usado na importação para o Pool.
 */
export function mapCnpjApiRecordToCandidate(
  record: CnpjApiRecord,
  options: { alreadyInPool: boolean; cached304: boolean; fallbackCnpj?: string },
): CnpjCaptureCandidate {
  const est = record.estabelecimento;
  const cnpj = (est?.cnpj ?? options.fallbackCnpj ?? '').replace(/\D/g, '');
  const cnaeId = cleanText(est?.atividade_principal?.id);
  const companySizeLabel = cleanText(record.porte?.descricao);

  return {
    cnpj,
    companyName: cleanText(record.razao_social),
    tradeName: cleanText(est?.nome_fantasia),
    situacaoCadastral: cleanText(est?.situacao_cadastral),
    openingDate: cleanText(est?.data_inicio_atividade),
    establishmentType: mapEstablishmentType(est?.tipo),
    primaryCnae: cnaeId,
    cnaeDescription: cleanText(est?.atividade_principal?.descricao),
    capitalSocial: toFiniteNumber(record.capital_social),
    companySize: mapCompanySize(companySizeLabel ?? record.porte?.id),
    companySizeLabel,
    naturezaJuridica: cleanText(record.natureza_juridica?.descricao),
    sector: deriveSectorFromCnae(cnaeId),
    phone1: formatPhone(est?.ddd1, est?.telefone1),
    phone2: formatPhone(est?.ddd2, est?.telefone2),
    email: cleanText(est?.email)?.toLowerCase() ?? null,
    postalCode: cleanText(est?.cep)?.replace(/\D/g, '') || null,
    street: cleanText(est?.logradouro),
    number: cleanText(est?.numero),
    complement: cleanText(est?.complemento),
    neighborhood: cleanText(est?.bairro),
    city: cleanText(est?.cidade?.nome),
    state: cleanText(est?.estado?.sigla)?.toUpperCase().slice(0, 2) ?? null,
    simplesOptante: mapYesNo(record.simples?.simples),
    meiOptante: mapYesNo(record.simples?.mei),
    socios: mapSocios(record),
    alreadyInPool: options.alreadyInPool,
    cached304: options.cached304,
  };
}

/** Cria um candidato mínimo quando a busca retornou o CNPJ, mas o enriquecimento falhou. */
export function buildMinimalCandidate(
  cnpj: string,
  alreadyInPool: boolean,
): CnpjCaptureCandidate {
  return {
    cnpj: cnpj.replace(/\D/g, ''),
    companyName: null,
    tradeName: null,
    situacaoCadastral: null,
    openingDate: null,
    establishmentType: null,
    primaryCnae: null,
    cnaeDescription: null,
    capitalSocial: null,
    companySize: null,
    companySizeLabel: null,
    naturezaJuridica: null,
    sector: 'OUTROS',
    phone1: null,
    phone2: null,
    email: null,
    postalCode: null,
    street: null,
    number: null,
    complement: null,
    neighborhood: null,
    city: null,
    state: null,
    simplesOptante: null,
    meiOptante: null,
    socios: [],
    alreadyInPool,
    cached304: false,
    enrichmentFailed: true,
  };
}

/** Converte `CnpjApiRecord` para `CnpjData` (formato esperado por `BrasilApiService`). */
export function mapCnpjApiRecordToCnpjData(record: CnpjApiRecord): CnpjData {
  const est = record.estabelecimento;
  const phone1 = formatPhone(est?.ddd1, est?.telefone1);

  return {
    cnpj: cleanText(est?.cnpj)?.replace(/\D/g, '') ?? null,
    razao_social: cleanText(record.razao_social),
    nome_fantasia: cleanText(est?.nome_fantasia),
    cnae_fiscal: cleanText(est?.atividade_principal?.id),
    cnae_fiscal_descricao: cleanText(est?.atividade_principal?.descricao),
    capital_social: toFiniteNumber(record.capital_social),
    descricao_situacao_cadastral: cleanText(est?.situacao_cadastral),
    municipio: cleanText(est?.cidade?.nome),
    uf: cleanText(est?.estado?.sigla)?.toUpperCase().slice(0, 2) ?? null,
    cep: cleanText(est?.cep)?.replace(/\D/g, '') || null,
    logradouro: cleanText(est?.logradouro),
    numero: cleanText(est?.numero),
    complemento: cleanText(est?.complemento),
    bairro: cleanText(est?.bairro),
    ddd_telefone_1: phone1,
    porte: cleanText(record.porte?.descricao),
    qsa: Array.isArray(record.socios)
      ? record.socios.map((socio) => ({
          nome_socio: cleanText(socio?.nome),
          qualificacao_socio: cleanText(socio?.qualificacao_socio?.descricao),
          cnpj_cpf_do_socio: cleanText(socio?.cpf_cnpj_socio),
        }))
      : [],
  };
}

/** Detecta combinações de filtros em `estado_id=SP` que hoje podem estourar `503`. */
export function hasHeavySpCombination(filters: CnpjApiFilters): boolean {
  const uf = filters.estado_id?.trim().toUpperCase();
  if (uf !== 'SP') return false;

  return HEAVY_SP_COMBINATION_FILTERS.some((key) => {
    const value = filters[key];
    return typeof value === 'string' && value.trim().length > 0;
  });
}

/**
 * Detecta múltiplas cidades (`cidade_id` com vírgula) combinadas com CNAE,
 * caso documentado em produção que pode passar do limite de 8s (`503`).
 */
export function hasHeavyMultiCityCnaeCombination(
  filters: CnpjApiFilters,
): boolean {
  const cities = (filters.cidade_id ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  if (cities.length < 2) return false;

  return Boolean(
    filters.atividade_principal_id?.trim() ||
      filters.atividade_secundaria_id?.trim() ||
      filters.atividade_id?.trim(),
  );
}
