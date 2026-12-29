import { Injectable, Logger } from '@nestjs/common';
import { BusinessException } from '../../common/errors/business.exception.js';
import { env } from '../../config/env.js';
import { RedisService } from '../../redis/redis.service.js';
import { normalizeCnpj } from '../brasilapi/brasilapi.service.js';
import {
  ALLOWED_CNPJ_FILTERS,
  type CnpjApiFilterKey,
  type CnpjApiFilters,
  type CnpjApiLookupResult,
  type CnpjApiQuotaInfo,
  type CnpjApiRecord,
  type CnpjApiSearchResponse,
  type CnpjApiTokenResponse,
} from './cnpj-api.types.js';

const TOKEN_TIMEOUT_MS = 10_000;
const SINGLE_TIMEOUT_MS = 15_000;
const SEARCH_TIMEOUT_MS = 25_000;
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

    if (response.status === 429) {
      throw new BusinessException(
        429,
        'CNPJ_API_RATE_LIMIT',
        'Limite de requisições atingido na API de CNPJ. Aguarde alguns instantes e tente novamente.',
      );
    }

    if (response.status === 503) {
      throw new BusinessException(
        503,
        'CNPJ_API_TIMEOUT',
        'A API de CNPJ demorou demais para responder. Tente novamente em instantes.',
      );
    }

    if (!response.ok) {
      throw new BusinessException(
        502,
        'CNPJ_API_UNAVAILABLE',
        `A API de CNPJ respondeu ${response.status} ao consultar ${cnpj}.`,
      );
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

    if (response.status === 422) {
      await this.throwValidationError(response);
    }

    if (response.status === 429) {
      throw new BusinessException(
        429,
        'CNPJ_API_RATE_LIMIT',
        'Limite de requisições atingido na API de CNPJ. Aguarde alguns instantes e tente novamente.',
      );
    }

    if (response.status === 503) {
      throw new BusinessException(
        503,
        'CNPJ_API_TIMEOUT',
        'A consulta demorou demais na API de CNPJ. Evite combinar estado SP com CNAE, município, CEP, razão social, nome fantasia, sócio ou natureza jurídica, ou refine usando data de início de atividade.',
      );
    }

    if (!response.ok) {
      throw new BusinessException(
        502,
        'CNPJ_API_UNAVAILABLE',
        `A API de CNPJ respondeu ${response.status} na busca.`,
      );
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

  private async throwValidationError(response: Response): Promise<never> {
    let erro = '';
    let mensagem = '';

    try {
      const payload = (await response.json()) as {
        erro?: string;
        mensagem?: string;
      };
      erro = payload.erro ?? '';
      mensagem = payload.mensagem ?? '';
    } catch {
      // ignora corpo inválido
    }

    if (erro === 'filtro_obrigatorio') {
      throw new BusinessException(
        422,
        'CNPJ_FILTER_REQUIRED',
        mensagem ||
          'Informe pelo menos um filtro para pesquisar CNPJs.',
      );
    }

    if (erro === 'filtro_desconhecido') {
      throw new BusinessException(
        422,
        'CNPJ_FILTER_UNKNOWN',
        mensagem || 'Um dos filtros informados não é reconhecido pela API de CNPJ.',
      );
    }

    throw new BusinessException(
      422,
      'CNPJ_API_VALIDATION_ERROR',
      mensagem || 'Parâmetros inválidos na busca de CNPJs.',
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
