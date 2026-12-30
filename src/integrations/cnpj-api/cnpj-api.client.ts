import { Injectable, Logger } from '@nestjs/common';
import { BusinessException } from '../../common/errors/business.exception.js';
import { env } from '../../config/env.js';
import { RedisService } from '../../redis/redis.service.js';
import { normalizeCnpj } from '../../common/text/cnpj.js';
import {
  ALLOWED_CNPJ_FILTERS,
  type CnpjApiCityItem,
  type CnpjApiCnaeItem,
  type CnpjApiFilterKey,
  type CnpjApiFilters,
  type CnpjApiHealthResponse,
  type CnpjApiLegalNatureItem,
  type CnpjApiLookupResult,
  type CnpjApiQuotaInfo,
  type CnpjApiRecord,
  type CnpjApiSearchResponse,
  type CnpjApiSituationItem,
  type CnpjApiStateItem,
  type CnpjApiTokenResponse,
} from './cnpj-api.types.js';

const TOKEN_TIMEOUT_MS = 10_000;
const SINGLE_TIMEOUT_MS = 15_000;
const SEARCH_TIMEOUT_MS = 25_000;
const HEALTH_TIMEOUT_MS = 6_000;
const HEALTH_CACHE_TTL_MS = 60_000;
const CATALOG_CACHE_TTL_MS = 10 * 60 * 1000;
const TOKEN_REFRESH_MARGIN_MS = 60_000;
const DEFAULT_TOKEN_TTL_SEC = 3_600;
const ALLOWED_FILTER_SET = new Set<string>(ALLOWED_CNPJ_FILTERS);

interface CachedCnpjEntry {
  etag: string | null;
  record: CnpjApiRecord;
}

function parseIntHeader(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function readQuota(headers: Headers): CnpjApiQuotaInfo {
  return {
    quotaLimit: parseIntHeader(headers.get('x-quota-limit')),
    quotaRemaining: parseIntHeader(headers.get('x-quota-remaining')),
    rateLimitLimit: parseIntHeader(headers.get('x-ratelimit-limit')),
    rateLimitRemaining: parseIntHeader(headers.get('x-ratelimit-remaining')),
  };
}

function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === 'AbortError' || error.name === 'TimeoutError';
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Cliente HTTP da API própria de CNPJ (`https://cnpj.kingdevtec.com`).
 *
 * - Autentica via OAuth2 `client_credentials` com cache em memória e renovação
 *   automática em caso de `401`.
 * - Mantém cache persistente no Redis com `ETag` (`If-None-Match` → `304`,
 *   sem consumir cota).
 * - Mapeia explicitamente os erros `401`, `422` (`filtro_obrigatorio` /
 *   `filtro_desconhecido`), `429` e `503` (`consulta_demorou_demais`).
 */
@Injectable()
export class CnpjApiClient {
  private readonly logger = new Logger(CnpjApiClient.name);

  private accessToken: string | null = null;
  private tokenExpiresAt = 0;
  private inflightToken: Promise<string> | null = null;
  private lastQuota: CnpjApiQuotaInfo | null = null;
  private cachedHealth: CnpjApiHealthResponse | null = null;
  private healthExpiresAt = 0;
  private cachedStates: { data: CnpjApiStateItem[]; expiresAt: number } | null =
    null;
  private cachedCities = new Map<
    string,
    { data: CnpjApiCityItem[]; expiresAt: number }
  >();
  private cachedCnaes: { data: CnpjApiCnaeItem[]; expiresAt: number } | null =
    null;
  private cachedLegalNatures: {
    data: CnpjApiLegalNatureItem[];
    expiresAt: number;
  } | null = null;
  private cachedSituations: {
    data: CnpjApiSituationItem[];
    expiresAt: number;
  } | null = null;

  constructor(private readonly redis: RedisService) {}

  isEnabled(): boolean {
    return env().CNPJ_API_ENABLED;
  }

  getBaseUrl(): string {
    return env().CNPJ_API_BASE;
  }

  getLastQuota(): CnpjApiQuotaInfo | null {
    return this.lastQuota;
  }

  /** Consulta `/health` da API de CNPJ (sem token, cache em memória de 60s). */
  async getHealth(): Promise<CnpjApiHealthResponse | null> {
    if (Date.now() < this.healthExpiresAt) {
      return this.cachedHealth;
    }

    try {
      const response = await fetch(`${this.getBaseUrl()}/health`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
      });

      if (!response.ok && response.status !== 503) {
        return null;
      }

      const payload = (await response.json()) as CnpjApiHealthResponse;
      this.cachedHealth = payload;
      this.healthExpiresAt = Date.now() + HEALTH_CACHE_TTL_MS;
      return payload;
    } catch (error) {
      this.logger.warn(`Falha ao consultar /health da API de CNPJ: ${messageOf(error)}`);
      return null;
    }
  }

  /** Catálogo de estados (`GET /v1/estados`) — não consome cota mensal. */
  async listStates(nome?: string): Promise<CnpjApiStateItem[]> {
    this.assertConfigured();

    const trimmedNome = nome?.trim();
    if (!trimmedNome && this.cachedStates && Date.now() < this.cachedStates.expiresAt) {
      return this.cachedStates.data;
    }

    const params = new URLSearchParams();
    if (trimmedNome) {
      params.set('nome', trimmedNome);
    }
    const qs = params.toString();
    const response = await this.authorizedFetch(`/v1/estados${qs ? `?${qs}` : ''}`, {
      timeoutMs: SINGLE_TIMEOUT_MS,
    });
    this.updateLastQuota(readQuota(response.headers));

    if (!response.ok) {
      await this.handleErrorResponse(response, 'estados');
    }

    const payload = (await response.json()) as { data?: CnpjApiStateItem[] };
    const data = payload.data ?? [];
    if (!trimmedNome) {
      this.cachedStates = { data, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
    }
    return data;
  }

  /** Catálogo de cidades (`GET /v1/cidades`) — não consome cota mensal. */
  async listCities(options: {
    estado_id?: string;
    nome?: string;
  } = {}): Promise<CnpjApiCityItem[]> {
    this.assertConfigured();

    const normalizedState = options.estado_id?.trim().toUpperCase() ?? '';
    const trimmedNome = options.nome?.trim();
    const cacheKey = normalizedState || '__ALL__';

    if (!trimmedNome) {
      const cached = this.cachedCities.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        return cached.data;
      }
    }

    const params = new URLSearchParams();
    if (normalizedState) {
      params.set('estado_id', normalizedState);
    }
    if (trimmedNome) {
      params.set('nome', trimmedNome);
    }
    const qs = params.toString();
    const response = await this.authorizedFetch(`/v1/cidades${qs ? `?${qs}` : ''}`, {
      timeoutMs: SINGLE_TIMEOUT_MS,
    });
    this.updateLastQuota(readQuota(response.headers));

    if (!response.ok) {
      await this.handleErrorResponse(response, 'cidades');
    }

    const payload = (await response.json()) as { data?: CnpjApiCityItem[] };
    const data = payload.data ?? [];
    if (!trimmedNome) {
      this.cachedCities.set(cacheKey, {
        data,
        expiresAt: Date.now() + CATALOG_CACHE_TTL_MS,
      });
    }
    return data;
  }

  /** Catálogo de CNAEs (`GET /v1/cnaes`) — não consome cota mensal. */
  async listCnaes(options: {
    prefixo?: string;
    nome?: string;
  } = {}): Promise<CnpjApiCnaeItem[]> {
    this.assertConfigured();

    const trimmedPrefix = options.prefixo?.trim();
    const trimmedNome = options.nome?.trim();
    if (
      !trimmedPrefix &&
      !trimmedNome &&
      this.cachedCnaes &&
      Date.now() < this.cachedCnaes.expiresAt
    ) {
      return this.cachedCnaes.data;
    }

    const params = new URLSearchParams();
    if (trimmedPrefix) {
      params.set('prefixo', trimmedPrefix);
    }
    if (trimmedNome) {
      params.set('nome', trimmedNome);
    }
    const qs = params.toString();
    const response = await this.authorizedFetch(`/v1/cnaes${qs ? `?${qs}` : ''}`, {
      timeoutMs: SINGLE_TIMEOUT_MS,
    });
    this.updateLastQuota(readQuota(response.headers));

    if (!response.ok) {
      await this.handleErrorResponse(response, 'cnaes');
    }

    const payload = (await response.json()) as { data?: CnpjApiCnaeItem[] };
    const data = payload.data ?? [];
    if (!trimmedPrefix && !trimmedNome) {
      this.cachedCnaes = { data, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
    }
    return data;
  }

  /** Catálogo de naturezas jurídicas (`GET /v1/naturezas-juridicas`) — não consome cota mensal. */
  async listLegalNatures(nome?: string): Promise<CnpjApiLegalNatureItem[]> {
    this.assertConfigured();

    const trimmedNome = nome?.trim();
    if (
      !trimmedNome &&
      this.cachedLegalNatures &&
      Date.now() < this.cachedLegalNatures.expiresAt
    ) {
      return this.cachedLegalNatures.data;
    }

    const params = new URLSearchParams();
    if (trimmedNome) {
      params.set('nome', trimmedNome);
    }
    const qs = params.toString();
    const response = await this.authorizedFetch(
      `/v1/naturezas-juridicas${qs ? `?${qs}` : ''}`,
      { timeoutMs: SINGLE_TIMEOUT_MS },
    );
    this.updateLastQuota(readQuota(response.headers));

    if (!response.ok) {
      await this.handleErrorResponse(response, 'naturezas jurídicas');
    }

    const payload = (await response.json()) as {
      data?: CnpjApiLegalNatureItem[];
    };
    const data = payload.data ?? [];
    if (!trimmedNome) {
      this.cachedLegalNatures = {
        data,
        expiresAt: Date.now() + CATALOG_CACHE_TTL_MS,
      };
    }
    return data;
  }

  /** Catálogo de situações cadastrais (`GET /v1/situacoes-cadastrais`) — não consome cota mensal. */
  async listSituations(): Promise<CnpjApiSituationItem[]> {
    this.assertConfigured();

    if (
      this.cachedSituations &&
      Date.now() < this.cachedSituations.expiresAt
    ) {
      return this.cachedSituations.data;
    }

    const response = await this.authorizedFetch('/v1/situacoes-cadastrais', {
      timeoutMs: SINGLE_TIMEOUT_MS,
    });
    this.updateLastQuota(readQuota(response.headers));

    if (!response.ok) {
      await this.handleErrorResponse(response, 'situações cadastrais');
    }

    const payload = (await response.json()) as {
      data?: CnpjApiSituationItem[];
    };
    const data = payload.data ?? [];
    this.cachedSituations = {
      data,
      expiresAt: Date.now() + CATALOG_CACHE_TTL_MS,
    };
    return data;
  }

  /** Consulta um CNPJ individual com suporte a `ETag` / `If-None-Match` (`304`). */
  async getCnpj(rawCnpj: string): Promise<CnpjApiLookupResult | null> {
    this.assertConfigured();

    const cnpj = normalizeCnpj(rawCnpj);
    if (!cnpj) {
      throw new BusinessException(
        400,
        'INVALID_CNPJ',
        'Informe um CNPJ válido com 14 dígitos.',
      );
    }

    const cached = await this.readCache(cnpj);
    const headers: Record<string, string> = {};
    if (cached?.etag) {
      headers['If-None-Match'] = cached.etag;
    }

    const response = await this.authorizedFetch(`/v1/cnpj/${cnpj}`, {
      headers,
      timeoutMs: SINGLE_TIMEOUT_MS,
    });

    const quota = readQuota(response.headers);
    this.updateLastQuota(quota);

    if (response.status === 304 && cached?.record) {
      return {
        record: cached.record,
        etag: cached.etag,
        cached304: true,
        quota,
      };
    }

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      await this.handleErrorResponse(response, `ao consultar ${cnpj}`);
    }

    const record = (await response.json()) as CnpjApiRecord;
    const etag = response.headers.get('etag');

    await this.writeCache(cnpj, { etag, record });

    return {
      record,
      etag,
      cached304: false,
      quota,
    };
  }

  /** Pesquisa CNPJs paginados por cursor (`GET /v1/cnpj`). */
  async searchCnpjs(
    rawFilters: CnpjApiFilters,
    options: { limite?: number; cursor?: string } = {},
  ): Promise<{ response: CnpjApiSearchResponse; quota: CnpjApiQuotaInfo }> {
    this.assertConfigured();

    const params = new URLSearchParams();
    let filterCount = 0;

    for (const [key, rawValue] of Object.entries(rawFilters)) {
      if (!ALLOWED_FILTER_SET.has(key)) {
        throw new BusinessException(
          422,
          'CNPJ_FILTER_UNKNOWN',
          `O filtro "${key}" não é aceito pela API de CNPJ.`,
        );
      }

      const value = typeof rawValue === 'string' ? rawValue.trim() : '';
      if (!value) continue;

      params.set(key as CnpjApiFilterKey, value);
      filterCount += 1;
    }

    if (filterCount === 0) {
      throw new BusinessException(
        422,
        'CNPJ_FILTER_REQUIRED',
        'Informe pelo menos um filtro para pesquisar CNPJs (ex.: situação cadastral, UF, CNAE ou data de abertura).',
      );
    }

    const limite = Math.min(Math.max(options.limite ?? 20, 1), 100);
    params.set('limite', String(limite));

    if (options.cursor?.trim()) {
      params.set('cursor', options.cursor.trim());
    }

    const response = await this.authorizedFetch(
      `/v1/cnpj?${params.toString()}`,
      { timeoutMs: SEARCH_TIMEOUT_MS },
    );

    const quota = readQuota(response.headers);
    this.updateLastQuota(quota);

    // Conforme api.md, busca sem resultados retorna 404 sem_resultados sem gastar cota.
    if (response.status === 404) {
      return {
        response: {
          paginacao: {
            limite,
            total: 0,
            total_limitado: false,
            tem_proxima_pagina: false,
            tem_pagina_anterior: false,
            cursor_consulta_atual: null,
            cursor_pagina_atual: null,
            proximo_cursor: null,
            cursor_anterior: null,
          },
          filtros_aplicados: Object.fromEntries(params.entries()),
          data: [],
        },
        quota,
      };
    }

    if (!response.ok) {
      await this.handleErrorResponse(response, 'na busca');
    }

    const data = (await response.json()) as CnpjApiSearchResponse;
    return { response: data, quota };
  }

  private assertConfigured(): void {
    if (!this.isEnabled()) {
      throw new BusinessException(
        422,
        'CNPJ_API_NOT_CONFIGURED',
        'API de CNPJ não configurada no servidor (defina CNPJ_API_CLIENT_ID e CNPJ_API_CLIENT_SECRET).',
      );
    }
  }

  private updateLastQuota(quota: CnpjApiQuotaInfo): void {
    if (
      quota.quotaLimit !== null ||
      quota.quotaRemaining !== null ||
      quota.rateLimitLimit !== null ||
      quota.rateLimitRemaining !== null
    ) {
      this.lastQuota = quota;
    }
  }

  private async handleErrorResponse(
    response: Response,
    context: string,
  ): Promise<never> {
    let erro = '';
    let mensagem = '';
    let upgradeUrl: string | undefined;

    try {
      const payload = (await response.json()) as {
        erro?: string;
        mensagem?: string;
        upgrade_url?: string;
      };
      erro = payload.erro ?? '';
      mensagem = payload.mensagem ?? '';
      upgradeUrl = payload.upgrade_url;
    } catch {
      // ignora corpo inválido ou vazio
    }

    const retryAfter = parseIntHeader(response.headers.get('retry-after'));

    if (response.status === 403 && erro === 'plano_sem_busca') {
      throw new BusinessException(
        403,
        'CNPJ_API_PLAN_NO_SEARCH',
        mensagem || 'Seu plano na API de CNPJ não inclui busca por filtros.',
        upgradeUrl ? { upgrade_url: upgradeUrl } : undefined,
      );
    }

    if (response.status === 422) {
      if (erro === 'filtro_obrigatorio') {
        throw new BusinessException(
          422,
          'CNPJ_FILTER_REQUIRED',
          mensagem || 'Informe pelo menos um filtro para pesquisar CNPJs.',
        );
      }

      if (erro === 'filtro_desconhecido') {
        throw new BusinessException(
          422,
          'CNPJ_FILTER_UNKNOWN',
          mensagem ||
            'Um dos filtros informados não é reconhecido pela API de CNPJ.',
        );
      }

      if (erro === 'filtro_invalido') {
        throw new BusinessException(
          422,
          'CNPJ_FILTER_INVALID',
          mensagem || 'Um dos filtros informados é inválido.',
        );
      }

      if (erro === 'cursor_invalido') {
        throw new BusinessException(
          422,
          'CNPJ_CURSOR_INVALID',
          mensagem || 'Cursor de paginação inválido ou expirado.',
        );
      }

      if (erro === 'estado_invalido') {
        throw new BusinessException(
          422,
          'CNPJ_STATE_INVALID',
          mensagem || 'Use a sigla de uma UF válida (ex.: SP).',
        );
      }

      if (erro === 'cnpj_invalido') {
        throw new BusinessException(
          422,
          'INVALID_CNPJ',
          mensagem || 'Informe 14 dígitos, com ou sem máscara.',
        );
      }

      throw new BusinessException(
        422,
        'CNPJ_API_VALIDATION_ERROR',
        mensagem || 'Parâmetros inválidos na API de CNPJ.',
      );
    }

    if (response.status === 429) {
      if (erro === 'quota_exceeded') {
        throw new BusinessException(
          429,
          'CNPJ_API_QUOTA_EXCEEDED',
          mensagem || 'Cota mensal da API de CNPJ esgotada.',
          {
            ...(retryAfter !== null ? { retry_after_seconds: retryAfter } : {}),
            ...(upgradeUrl ? { upgrade_url: upgradeUrl } : {}),
          },
        );
      }

      throw new BusinessException(
        429,
        'CNPJ_API_RATE_LIMIT',
        mensagem ||
          'Limite de requisições atingido na API de CNPJ. Aguarde alguns instantes e tente novamente.',
        retryAfter !== null ? { retry_after_seconds: retryAfter } : undefined,
      );
    }

    if (response.status === 503) {
      if (erro === 'referencia_indisponivel') {
        throw new BusinessException(
          503,
          'CNPJ_API_REFERENCE_UNAVAILABLE',
          mensagem || 'Catálogo de referência indisponível na API de CNPJ.',
        );
      }

      throw new BusinessException(
        503,
        'CNPJ_API_TIMEOUT',
        mensagem ||
          'A busca passou do tempo limite (8s); use mais filtros ou evite combinar várias cidades com CNAE.',
      );
    }

    throw new BusinessException(
      502,
      'CNPJ_API_UNAVAILABLE',
      `A API de CNPJ respondeu ${response.status} ${context}.`,
    );
  }

  private async authorizedFetch(
    path: string,
    options: { headers?: Record<string, string>; timeoutMs: number },
    isRetry = false,
  ): Promise<Response> {
    const token = await this.getAccessToken(isRetry);
    const url = `${this.getBaseUrl()}${path}`;

    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          ...options.headers,
        },
        signal: AbortSignal.timeout(options.timeoutMs),
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw new BusinessException(
          503,
          'CNPJ_API_TIMEOUT',
          'A consulta demorou demais na API de CNPJ. Evite combinar estado SP com CNAE, município, CEP, razão social, nome fantasia, sócio ou natureza jurídica, ou refine usando data de início de atividade.',
        );
      }

      throw new BusinessException(
        502,
        'CNPJ_API_UNAVAILABLE',
        `Falha de conexão com a API de CNPJ: ${messageOf(error)}`,
      );
    }

    if (response.status === 401) {
      this.accessToken = null;
      this.tokenExpiresAt = 0;

      if (!isRetry) {
        return this.authorizedFetch(path, options, true);
      }

      throw new BusinessException(
        502,
        'CNPJ_API_AUTH_ERROR',
        'Credenciais da API de CNPJ inválidas ou não autorizadas.',
      );
    }

    return response;
  }

  private async getAccessToken(forceRefresh = false): Promise<string> {
    if (!forceRefresh && this.accessToken && Date.now() < this.tokenExpiresAt) {
      return this.accessToken;
    }

    if (this.inflightToken) {
      return this.inflightToken;
    }

    const promise = this.requestNewToken().finally(() => {
      this.inflightToken = null;
    });
    this.inflightToken = promise;
    return promise;
  }

  private async requestNewToken(): Promise<string> {
    const config = env();
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: config.CNPJ_API_CLIENT_ID ?? '',
      client_secret: config.CNPJ_API_CLIENT_SECRET ?? '',
    });

    let response: Response;
    try {
      response = await fetch(`${this.getBaseUrl()}/oauth/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: body.toString(),
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
    } catch (error) {
      throw new BusinessException(
        502,
        'CNPJ_API_UNAVAILABLE',
        `Não foi possível autenticar na API de CNPJ: ${messageOf(error)}`,
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new BusinessException(
        502,
        'CNPJ_API_AUTH_ERROR',
        'Credenciais da API de CNPJ inválidas ou não autorizadas.',
      );
    }

    if (!response.ok) {
      throw new BusinessException(
        502,
        'CNPJ_API_AUTH_ERROR',
        `A API de CNPJ respondeu ${response.status} ao obter token OAuth2.`,
      );
    }

    const payload = (await response.json()) as CnpjApiTokenResponse;
    if (!payload?.access_token) {
      throw new BusinessException(
        502,
        'CNPJ_API_AUTH_ERROR',
        'Resposta inválida ao autenticar na API de CNPJ (token ausente).',
      );
    }

    const ttlSec = Math.max(
      payload.expires_in ?? DEFAULT_TOKEN_TTL_SEC,
      120,
    );
    this.accessToken = payload.access_token;
    this.tokenExpiresAt = Date.now() + ttlSec * 1000 - TOKEN_REFRESH_MARGIN_MS;

    return this.accessToken;
  }

  private async readCache(cnpj: string): Promise<CachedCnpjEntry | null> {
    try {
      const raw = await this.redis.getCnpjApiCache(cnpj);
      if (!raw) return null;
      return JSON.parse(raw) as CachedCnpjEntry;
    } catch (error) {
      this.logger.warn(
        `Falha ao ler cache da API de CNPJ para ${cnpj}: ${messageOf(error)}`,
      );
      return null;
    }
  }

  private async writeCache(
    cnpj: string,
    entry: CachedCnpjEntry,
  ): Promise<void> {
    try {
      await this.redis.setCnpjApiCache(cnpj, JSON.stringify(entry));
    } catch (error) {
      this.logger.warn(
        `Falha ao gravar cache da API de CNPJ para ${cnpj}: ${messageOf(error)}`,
      );
    }
  }
}
