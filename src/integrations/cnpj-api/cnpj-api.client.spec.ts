import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessException } from '../../common/errors/business.exception.js';
import type { RedisService } from '../../redis/redis.service.js';
import { ALLOWED_CNPJ_FILTERS } from './cnpj-api.types.js';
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

  it('consulta /health e catálogos (/estados, /cidades, /cnaes) e mapeia 403/422/429', async () => {
    const redis = makeRedis();
    const fetchMock = vi
      .fn<typeof fetch>()
      // /health
      .mockResolvedValueOnce(
        makeJsonResponse({
          status: 'ok',
          versao: '0.1.0',
          bases: { cnpj: { ok: true, estabelecimentos: 74791846, mes_dump: '2026-12' } },
        }),
      )
      // token
      .mockResolvedValueOnce(
        makeJsonResponse({ access_token: 'tok-cat', expires_in: 3600 }),
      )
      // /v1/estados
      .mockResolvedValueOnce(
        makeJsonResponse({ total: 1, data: [{ id: 'MG', nome: 'Minas Gerais' }] }),
      )
      // /v1/cidades
      .mockResolvedValueOnce(
        makeJsonResponse({
          estado_id: 'SP',
          total: 1,
          data: [{ id: '6291', nome: 'CAMPINAS' }],
        }),
      )
      // /v1/cnaes
      .mockResolvedValueOnce(
        makeJsonResponse({
          total: 1,
          data: [{ codigo: '6203100', descricao: 'Licenciamento de software' }],
        }),
      )
      // 403 plano_sem_busca
      .mockResolvedValueOnce(
        makeJsonResponse(
          {
            erro: 'plano_sem_busca',
            mensagem: 'Plano sem busca',
            upgrade_url: 'https://cnpj.kingdevtec.com/planos',
          },
          403,
        ),
      )
      // 422 cursor_invalido
      .mockResolvedValueOnce(
        makeJsonResponse(
          { erro: 'cursor_invalido', mensagem: 'cursor não reconhecido' },
          422,
        ),
      )
      // 429 quota_exceeded
      .mockResolvedValueOnce(
        makeJsonResponse(
          {
            erro: 'quota_exceeded',
            mensagem: 'cota mensal do plano esgotada',
            upgrade_url: 'https://cnpj.kingdevtec.com/planos',
          },
          429,
          { 'retry-after': '2592000' },
        ),
      )
      // 429 rate_limit_excedido
      .mockResolvedValueOnce(
        makeJsonResponse(
          { erro: 'rate_limit_excedido', mensagem: 'limite de 600 req/min' },
          429,
          { 'retry-after': '12' },
        ),
      );
    globalThis.fetch = fetchMock;

    const client = new CnpjApiClient(redis as unknown as RedisService);

    const health = await client.getHealth();
    expect(health?.bases?.cnpj?.mes_dump).toBe('2026-12');

    expect(await client.listStates('minas')).toEqual([
      { id: 'MG', nome: 'Minas Gerais' },
    ]);
    expect(
      await client.listCities({ estado_id: 'SP', nome: 'campinas' }),
    ).toEqual([{ id: '6291', nome: 'CAMPINAS' }]);
    expect(await client.listCnaes({ prefixo: '6203' })).toEqual([
      { codigo: '6203100', descricao: 'Licenciamento de software' },
    ]);

    await expect(
      client.searchCnpjs({ estado_id: 'MG' }),
    ).rejects.toMatchObject({
      code: 'CNPJ_API_PLAN_NO_SEARCH',
      details: { upgrade_url: 'https://cnpj.kingdevtec.com/planos' },
    });

    await expect(
      client.searchCnpjs({ estado_id: 'MG' }, { cursor: 'abc' }),
    ).rejects.toMatchObject({ code: 'CNPJ_CURSOR_INVALID' });

    await expect(
      client.searchCnpjs({ estado_id: 'MG' }),
    ).rejects.toMatchObject({
      code: 'CNPJ_API_QUOTA_EXCEEDED',
      details: {
        retry_after_seconds: 2592000,
        upgrade_url: 'https://cnpj.kingdevtec.com/planos',
      },
    });

    await expect(
      client.searchCnpjs({ estado_id: 'MG' }),
    ).rejects.toMatchObject({
      code: 'CNPJ_API_RATE_LIMIT',
      details: { retry_after_seconds: 12 },
    });
  });

  it('cacheia listStates() e listCities() em memória quando nome não é informado', async () => {
    const redis = makeRedis();
    const fetchMock = vi
      .fn<typeof fetch>()
      // token
      .mockResolvedValueOnce(
        makeJsonResponse({ access_token: 'tok-cache', expires_in: 3600 }),
      )
      // /v1/estados
      .mockResolvedValueOnce(
        makeJsonResponse({ total: 1, data: [{ id: 'SP', nome: 'São Paulo' }] }),
      )
      // /v1/cidades (todas)
      .mockResolvedValueOnce(
        makeJsonResponse({
          estado_id: null,
          total: 2,
          data: [
            { id: '7107', nome: 'SAO PAULO' },
            { id: '4123', nome: 'BELO HORIZONTE' },
          ],
        }),
      )
      // /v1/cidades?estado_id=SP
      .mockResolvedValueOnce(
        makeJsonResponse({
          estado_id: 'SP',
          total: 1,
          data: [{ id: '7107', nome: 'SAO PAULO' }],
        }),
      )
      // /v1/cidades?estado_id=SP&nome=camp (não deve usar cache)
      .mockResolvedValueOnce(
        makeJsonResponse({
          estado_id: 'SP',
          total: 1,
          data: [{ id: '6291', nome: 'CAMPINAS' }],
        }),
      );
    globalThis.fetch = fetchMock;

    const client = new CnpjApiClient(redis as unknown as RedisService);

    expect(await client.listStates()).toEqual([{ id: 'SP', nome: 'São Paulo' }]);
    expect(await client.listStates()).toEqual([{ id: 'SP', nome: 'São Paulo' }]);

    expect(await client.listCities()).toEqual([
      { id: '7107', nome: 'SAO PAULO' },
      { id: '4123', nome: 'BELO HORIZONTE' },
    ]);
    expect(await client.listCities()).toEqual([
      { id: '7107', nome: 'SAO PAULO' },
      { id: '4123', nome: 'BELO HORIZONTE' },
    ]);

    expect(await client.listCities({ estado_id: 'SP' })).toEqual([
      { id: '7107', nome: 'SAO PAULO' },
    ]);
    expect(await client.listCities({ estado_id: 'sp' })).toEqual([
      { id: '7107', nome: 'SAO PAULO' },
    ]);

    // Com `nome` preenchido sempre consulta a API
    expect(await client.listCities({ estado_id: 'SP', nome: 'camp' })).toEqual([
      { id: '6291', nome: 'CAMPINAS' },
    ]);

    // 1 token + 1 estados + 1 cidades(all) + 1 cidades(SP) + 1 cidades(SP, nome=camp)
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('cacheia listCnaes() sem filtros e trata 404 sem_resultados como lista vazia', async () => {
    const redis = makeRedis();
    const fetchMock = vi
      .fn<typeof fetch>()
      // token
      .mockResolvedValueOnce(
        makeJsonResponse({ access_token: 'tok-cnae', expires_in: 3600 }),
      )
      // /v1/cnaes (sem filtros)
      .mockResolvedValueOnce(
        makeJsonResponse({
          total: 1,
          data: [
            {
              codigo: '6203100',
              descricao: 'Licenciamento de software',
            },
          ],
        }),
      )
      // /v1/cnpj?... -> 404 sem_resultados
      .mockResolvedValueOnce(
        makeJsonResponse(
          {
            erro: 'sem_resultados',
            mensagem: 'nenhuma empresa bate com esses filtros',
          },
          404,
          { 'x-quota-limit': '1000', 'x-quota-remaining': '950' },
        ),
      );
    globalThis.fetch = fetchMock;

    const client = new CnpjApiClient(redis as unknown as RedisService);

    expect(await client.listCnaes()).toEqual([
      { codigo: '6203100', descricao: 'Licenciamento de software' },
    ]);
    expect(await client.listCnaes()).toEqual([
      { codigo: '6203100', descricao: 'Licenciamento de software' },
    ]);

    const emptySearch = await client.searchCnpjs({
      estado_id: 'SP',
      porte_id: '05',
    });
    expect(emptySearch.response.data).toEqual([]);
    expect(emptySearch.response.paginacao.total).toBe(0);
    expect(emptySearch.response.paginacao.tem_proxima_pagina).toBe(false);
    expect(emptySearch.quota.quotaRemaining).toBe(950);

    // 1 token + 1 cnaes + 1 busca 404
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('cacheia listLegalNatures() e listSituations() em memória', async () => {
    const redis = makeRedis();
    const fetchMock = vi
      .fn<typeof fetch>()
      // token
      .mockResolvedValueOnce(
        makeJsonResponse({ access_token: 'tok-ref', expires_in: 3600 }),
      )
      // /v1/naturezas-juridicas
      .mockResolvedValueOnce(
        makeJsonResponse({
          total: 1,
          data: [{ id: '2062', descricao: 'Sociedade Empresaria Limitada' }],
        }),
      )
      // /v1/situacoes-cadastrais
      .mockResolvedValueOnce(
        makeJsonResponse({
          total: 2,
          data: [
            { id: '01', descricao: 'Nula' },
            { id: '02', descricao: 'Ativa' },
          ],
        }),
      );
    globalThis.fetch = fetchMock;

    const client = new CnpjApiClient(redis as unknown as RedisService);

    expect(await client.listLegalNatures()).toEqual([
      { id: '2062', descricao: 'Sociedade Empresaria Limitada' },
    ]);
    expect(await client.listLegalNatures()).toEqual([
      { id: '2062', descricao: 'Sociedade Empresaria Limitada' },
    ]);

    expect(await client.listSituations()).toEqual([
      { id: '01', descricao: 'Nula' },
      { id: '02', descricao: 'Ativa' },
    ]);
    expect(await client.listSituations()).toEqual([
      { id: '01', descricao: 'Nula' },
      { id: '02', descricao: 'Ativa' },
    ]);

    // 1 token + 1 naturezas + 1 situações
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('ALLOWED_CNPJ_FILTERS inclui todos os novos filtros nativos da API', () => {
    const novos = [
      'mei',
      'somente_mei',
      'excluir_mei',
      'somente_simples',
      'excluir_simples',
      'somente_matriz',
      'somente_filial',
      'com_telefone',
      'somente_fixo',
      'somente_celular',
      'com_email',
      'bairro',
      'ddd',
      'termo',
      'capital_social_min',
      'capital_social_max',
    ];
    for (const key of novos) {
      expect(ALLOWED_CNPJ_FILTERS).toContain(key);
    }
  });

  it('envia somente_mei, bairro, ddd, capital e termo na URL e rejeita enrich/max_leads', async () => {
    const redis = makeRedis();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        makeJsonResponse({ access_token: 'tok-filtros', expires_in: 3600 }),
      )
      .mockResolvedValueOnce(
        makeJsonResponse({
          paginacao: {
            limite: 20,
            total: 1000,
            total_limitado: true,
            tem_proxima_pagina: true,
            tem_pagina_anterior: false,
            cursor_consulta_atual: null,
            cursor_pagina_atual: 'p1',
            proximo_cursor: 'cur-2',
            cursor_anterior: null,
          },
          filtros_aplicados: {
            estado_id: 'SP',
            cidade_id: ['6969'],
            mei: 'true',
          },
          data: ['35871929000170'],
        }),
      );
    globalThis.fetch = fetchMock;

    const client = new CnpjApiClient(redis as unknown as RedisService);

    await expect(
      client.searchCnpjs({
        estado_id: 'SP',
        enrich: 'true',
      } as unknown as Record<string, string>),
    ).rejects.toMatchObject({ code: 'CNPJ_FILTER_UNKNOWN' });

    await expect(
      client.searchCnpjs({
        estado_id: 'SP',
        max_leads: '50',
      } as unknown as Record<string, string>),
    ).rejects.toMatchObject({ code: 'CNPJ_FILTER_UNKNOWN' });

    const { response } = await client.searchCnpjs(
      {
        situacao_cadastral: '02',
        estado_id: 'SP',
        cidade_id: '6969',
        somente_mei: 'true',
        bairro: 'centro,bela vista',
        ddd: '11',
        capital_social_min: '10000.5',
        termo: 'SOLAR',
      },
      { limite: 20 },
    );

    const calledUrl = new URL(String(fetchMock.mock.calls[1][0]));
    expect(calledUrl.searchParams.get('somente_mei')).toBe('true');
    expect(calledUrl.searchParams.get('bairro')).toBe('centro,bela vista');
    expect(calledUrl.searchParams.get('ddd')).toBe('11');
    expect(calledUrl.searchParams.get('capital_social_min')).toBe('10000.5');
    expect(calledUrl.searchParams.get('termo')).toBe('SOLAR');
    expect(calledUrl.searchParams.has('enrich')).toBe(false);
    expect(calledUrl.searchParams.has('max_leads')).toBe(false);
    expect(response.filtros_aplicados).toEqual({
      estado_id: 'SP',
      cidade_id: ['6969'],
      mei: 'true',
    });
  });

  it('mapeia 422 filtro_invalido preservando a mensagem devolvida pela API', async () => {
    const redis = makeRedis();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        makeJsonResponse({ access_token: 'tok-err', expires_in: 3600 }),
      )
      .mockResolvedValueOnce(
        makeJsonResponse(
          {
            erro: 'filtro_invalido',
            mensagem: 'somente_fixo e somente_celular não combinam',
          },
          422,
        ),
      );
    globalThis.fetch = fetchMock;

    const client = new CnpjApiClient(redis as unknown as RedisService);

    await expect(
      client.searchCnpjs({
        estado_id: 'SP',
        somente_fixo: 'true',
        somente_celular: 'true',
      }),
    ).rejects.toMatchObject({
      code: 'CNPJ_FILTER_INVALID',
      message: 'somente_fixo e somente_celular não combinam',
    });
  });
});
