import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessException } from '../../common/errors/business.exception.js';
import type { RedisService } from '../../redis/redis.service.js';
import { CnpjApiClient } from './cnpj-api.client.js';

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = globalThis.fetch;

function makeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    getCnpjApiCache: vi.fn(async (cnpj: string) => store.get(cnpj) ?? null),
    setCnpjApiCache: vi.fn(async (cnpj: string, value: string) => {
      store.set(cnpj, value);
    }),
  };
}

function makeJsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('CnpjApiClient', () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
    process.env.REDIS_URL = 'redis://localhost:6379';
    process.env.CNPJ_API_BASE = 'https://cnpj.example.test';
    process.env.CNPJ_API_CLIENT_ID = 'fake-client-id';
    process.env.CNPJ_API_CLIENT_SECRET = 'fake-client-secret';
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    globalThis.fetch = ORIGINAL_FETCH;
    vi.restoreAllMocks();
  });

  it('autentica via OAuth2, cacheia ETag e reaproveita resposta 304 sem regravar', async () => {
    const redis = makeRedis();
    const fetchMock = vi
      .fn<typeof fetch>()
      // 1ª chamada: OAuth2 token
      .mockResolvedValueOnce(
        makeJsonResponse({ access_token: 'tok-1', expires_in: 3600 }),
      )
      // 2ª chamada: GET CNPJ -> 200 + ETag
      .mockResolvedValueOnce(
        makeJsonResponse(
          {
            razao_social: 'EMPRESA EXEMPLO SA',
            estabelecimento: { cnpj: '00000000000191' },
          },
          200,
          {
            etag: '"abc123"',
            'x-quota-limit': '1000',
            'x-quota-remaining': '999',
          },
        ),
      )
      // 3ª chamada: GET CNPJ com If-None-Match -> 304
      .mockResolvedValueOnce(
        new Response(null, {
          status: 304,
          headers: { 'x-quota-limit': '1000', 'x-quota-remaining': '999' },
        }),
      );
    globalThis.fetch = fetchMock;

    const client = new CnpjApiClient(redis as unknown as RedisService);

    const first = await client.getCnpj('00.000.000/0001-91');
    expect(first?.cached304).toBe(false);
    expect(first?.etag).toBe('"abc123"');
    expect(first?.record.razao_social).toBe('EMPRESA EXEMPLO SA');
    expect(first?.quota.quotaRemaining).toBe(999);
    expect(redis.setCnpjApiCache).toHaveBeenCalledTimes(1);

    const second = await client.getCnpj('00000000000191');
    expect(second?.cached304).toBe(true);
    expect(second?.record.razao_social).toBe('EMPRESA EXEMPLO SA');
    expect(redis.setCnpjApiCache).toHaveBeenCalledTimes(1);

    const thirdCallHeaders = fetchMock.mock.calls[2][1]?.headers as Record<
      string,
      string
    >;
    expect(thirdCallHeaders['If-None-Match']).toBe('"abc123"');
    expect(thirdCallHeaders.Authorization).toBe('Bearer tok-1');
  });

  it('renova o token automaticamente ao receber 401', async () => {
    const redis = makeRedis();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        makeJsonResponse({ access_token: 'tok-expirado', expires_in: 3600 }),
      )
      .mockResolvedValueOnce(makeJsonResponse({ erro: 'unauthorized' }, 401))
      .mockResolvedValueOnce(
        makeJsonResponse({ access_token: 'tok-novo', expires_in: 3600 }),
      )
      .mockResolvedValueOnce(
        makeJsonResponse({
          paginacao: {
            limite: 2,
            total: 1,
            total_limitado: false,
            tem_proxima_pagina: false,
            tem_pagina_anterior: false,
            cursor_consulta_atual: null,
            cursor_pagina_atual: null,
            proximo_cursor: null,
            cursor_anterior: null,
          },
          data: ['00000000000191'],
        }),
      );
    globalThis.fetch = fetchMock;

    const client = new CnpjApiClient(redis as unknown as RedisService);
    const { response } = await client.searchCnpjs({
      situacao_cadastral: '02',
    });

    expect(response.data).toEqual(['00000000000191']);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    const retryHeaders = fetchMock.mock.calls[3][1]?.headers as Record<
      string,
      string
    >;
    expect(retryHeaders.Authorization).toBe('Bearer tok-novo');
  });

  it('rejeita busca sem filtros (filtro_obrigatorio) e filtro desconhecido (filtro_desconhecido)', async () => {
    const redis = makeRedis();
    const fetchMock = vi.fn<typeof fetch>();
    globalThis.fetch = fetchMock;

    const client = new CnpjApiClient(redis as unknown as RedisService);

    await expect(client.searchCnpjs({})).rejects.toMatchObject({
      code: 'CNPJ_FILTER_REQUIRED',
    });
    await expect(
      client.searchCnpjs({ cor: 'azul' } as Record<string, string>),
    ).rejects.toMatchObject({
      code: 'CNPJ_FILTER_UNKNOWN',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('traduz 422 filtro_obrigatorio, 422 filtro_desconhecido e 503 consulta_demorou_demais', async () => {
    const redis = makeRedis();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        makeJsonResponse({ access_token: 'tok-1', expires_in: 3600 }),
      )
      .mockResolvedValueOnce(
        makeJsonResponse(
          { erro: 'filtro_obrigatorio', mensagem: 'informe pelo menos um filtro' },
          422,
        ),
      )
      .mockResolvedValueOnce(
        makeJsonResponse(
          { erro: 'filtro_desconhecido', mensagem: 'cor não é um filtro' },
          422,
        ),
      )
      .mockResolvedValueOnce(
        makeJsonResponse({ erro: 'consulta_demorou_demais' }, 503),
      );
    globalThis.fetch = fetchMock;

    const client = new CnpjApiClient(redis as unknown as RedisService);

    await expect(
      client.searchCnpjs({ situacao_cadastral: '02' }),
    ).rejects.toMatchObject({ code: 'CNPJ_FILTER_REQUIRED' });

    await expect(
      client.searchCnpjs({ situacao_cadastral: '02' }),
    ).rejects.toMatchObject({ code: 'CNPJ_FILTER_UNKNOWN' });

    const timeoutErr = await client
      .searchCnpjs({ estado_id: 'SP', atividade_id: '6201501' })
      .catch((error: unknown) => error);
    expect(timeoutErr).toBeInstanceOf(BusinessException);
    expect((timeoutErr as BusinessException).code).toBe('CNPJ_API_TIMEOUT');
    expect((timeoutErr as BusinessException).getStatus()).toBe(503);
  });
});
