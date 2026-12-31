import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { CnpjApiClient } from './cnpj-api.client.js';
import type { CnpjApiQuotaInfo, CnpjApiRecord } from './cnpj-api.types.js';
import { CnpjCaptureService } from './cnpj-capture.service.js';

const QUOTA: CnpjApiQuotaInfo = {
  quotaLimit: 1000000,
  quotaRemaining: 999900,
  rateLimitLimit: 600,
  rateLimitRemaining: 599,
};

function makeRecord(cnpj: string, name: string): CnpjApiRecord {
  return {
    razao_social: name,
    capital_social: '50000.00',
    porte: { id: '01', descricao: 'Micro Empresa' },
    estabelecimento: {
      cnpj,
      nome_fantasia: name,
      situacao_cadastral: 'Ativa',
      data_inicio_atividade: '2022-01-15',
      ddd1: '31',
      telefone1: '32220000',
      email: 'contato@empresa.test',
      estado: { sigla: 'MG', nome: 'Minas Gerais' },
      cidade: { id: 4123, nome: 'BELO HORIZONTE' },
      atividade_principal: { id: '6201501', descricao: 'Software' },
    },
    socios: [
      {
        nome: 'JOAO SOUZA',
        qualificacao_socio: { descricao: 'Sócio-Administrador' },
      },
    ],
  };
}

describe('CnpjCaptureService', () => {
  it('busca, enriquece, sinaliza já existente no Pool e emite alerta de várias cidades + CNAE', async () => {
    const prisma = {
      tenantLead: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ lead: { cnpj: '11111111000111' } }]),
      },
    };
    const client = {
      isEnabled: () => true,
      getBaseUrl: () => 'https://cnpj.example.test',
      getLastQuota: () => QUOTA,
      getHealth: vi.fn().mockResolvedValue({
        status: 'ok',
        bases: { cnpj: { ok: true, estabelecimentos: 74791846, mes_dump: '2026-12' } },
      }),
      searchCnpjs: vi.fn().mockResolvedValue({
        response: {
          paginacao: {
            limite: 2,
            total: 2,
            total_limitado: false,
            tem_proxima_pagina: false,
            tem_pagina_anterior: false,
            cursor_consulta_atual: null,
            cursor_pagina_atual: 'c1',
            proximo_cursor: null,
            cursor_anterior: null,
          },
          filtros_aplicados: { cidade_id: '7107,6001', atividade_principal_id: '6201501' },
          data: ['11111111000111', '22222222000122'],
        },
        quota: QUOTA,
      }),
      getCnpj: vi.fn(async (cnpj: string) => ({
        record: makeRecord(cnpj, `Empresa ${cnpj.slice(-4)}`),
        etag: '"e1"',
        cached304: cnpj === '11111111000111',
        quota: QUOTA,
      })),
    };

    const service = new CnpjCaptureService(
      prisma as unknown as PrismaService,
      client as unknown as CnpjApiClient,
    );

    const status = await service.getStatus();
    expect(status.health?.bases?.cnpj?.mes_dump).toBe('2026-12');

    const result = await service.search('tenant-1', {
      cidade_id: '7107,6001',
      atividade_principal_id: '6201501',
      limite: 2,
    });

    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.items).toHaveLength(2);
    expect(result.items[0].alreadyInPool).toBe(true);
    expect(result.items[0].cached304).toBe(true);
    expect(result.items[1].alreadyInPool).toBe(false);
    expect(result.items[1].cached304).toBe(false);
  });

  it('percorre páginas com cursor em importBatch e ignora CNPJs já presentes no Pool', async () => {
    const createdLead = {
      id: 'tl-1',
      tenantId: 'tenant-1',
      leadId: 'lead-1',
      stageId: 'stage-1',
      assignedUserId: null,
      creatorUserId: 'user-1',
      status: 'AVAILABLE',
      temperature: 'MORNO',
      customSector: 'solar',
      ticketValue: null,
      contractValue: null,
      proposalScope: null,
      lossReason: null,
      lastContactAt: null,
      claimedAt: null,
      wonAt: null,
      createdAt: new Date('2026-12-29T10:00:00.000Z'),
      updatedAt: new Date('2026-12-29T10:00:00.000Z'),
      deletedAt: null,
      lead: {
        id: 'lead-1',
        personType: 'PJ',
        cnpj: '22222222000122',
        cpf: null,
        companyName: 'Empresa 0122',
        tradeName: 'Empresa 0122',
        primaryCnae: '6201501',
        cnaeDescription: 'Software',
        capitalSocial: 50000,
        postalCode: null,
        street: null,
        number: null,
        complement: null,
        neighborhood: null,
        city: 'BELO HORIZONTE',
        state: 'MG',
        sector: 'OUTROS',
        companySize: 'ME',
        temperature: 'MORNO',
        createdAt: new Date('2026-12-29T10:00:00.000Z'),
        updatedAt: new Date('2026-12-29T10:00:00.000Z'),
        contacts: [],
        specialDates: [],
      },
      stage: {
        id: 'stage-1',
        name: 'Novo Lead',
        code: 'NOVO_LEAD',
        colorHex: '#2563eb',
        position: 0,
      },
      assignedUser: null,
      creatorUser: { id: 'user-1', name: 'Captador' },
    };

    const tx = {
      lead: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'lead-1' }),
      },
      tenantLead: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(createdLead),
      },
      leadContact: {
        count: vi.fn().mockResolvedValue(0),
        createMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
      leadTimelineNote: {
        create: vi.fn().mockResolvedValue({}),
      },
    };

    const prisma = {
      stage: {
        findFirst: vi.fn().mockResolvedValue({ id: 'stage-1' }),
      },
      tenantLead: {
        findMany: vi
          .fn()
          // 1ª página: 111 já está no pool
          .mockResolvedValueOnce([{ lead: { cnpj: '11111111000111' } }])
          // 2ª página: 222 é novo
          .mockResolvedValueOnce([])
          // dentro de importCnpjs: nenhum dos coletados está no pool
          .mockResolvedValueOnce([]),
      },
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    };

    const searchCnpjs = vi
      .fn()
      .mockResolvedValueOnce({
        response: {
          paginacao: {
            limite: 25,
            total: 2,
            total_limitado: false,
            tem_proxima_pagina: true,
            tem_pagina_anterior: false,
            cursor_consulta_atual: null,
            cursor_pagina_atual: 'p1',
            proximo_cursor: 'cursor-p2',
            cursor_anterior: null,
          },
          data: ['11111111000111'],
        },
        quota: QUOTA,
      })
      .mockResolvedValueOnce({
        response: {
          paginacao: {
            limite: 25,
            total: null,
            total_limitado: null,
            tem_proxima_pagina: false,
            tem_pagina_anterior: true,
            cursor_consulta_atual: 'cursor-p2',
            cursor_pagina_atual: 'p2',
            proximo_cursor: null,
            cursor_anterior: 'p1',
          },
          data: ['22222222000122'],
        },
        quota: QUOTA,
      });

    const client = {
      isEnabled: () => true,
      getBaseUrl: () => 'https://cnpj.example.test',
      getLastQuota: () => QUOTA,
      searchCnpjs,
      getCnpj: vi.fn(async (cnpj: string) => ({
        record: makeRecord(cnpj, `Empresa ${cnpj.slice(-4)}`),
        etag: '"e2"',
        cached304: false,
        quota: QUOTA,
      })),
    };

    const service = new CnpjCaptureService(
      prisma as unknown as PrismaService,
      client as unknown as CnpjApiClient,
    );

    const result = await service.importBatch('tenant-1', 'user-1', {
      situacao_cadastral: '02',
      max_leads: 1,
      custom_sector: 'solar',
    });

    expect(result.pagesVisited).toBe(2);
    expect(result.importedCount).toBe(1);
    expect(result.skippedCount).toBe(0);
    expect(result.hasMore).toBe(false);
    expect(searchCnpjs).toHaveBeenNthCalledWith(
      2,
      { situacao_cadastral: '02' },
      expect.objectContaining({ cursor: 'cursor-p2' }),
    );
  });

  it('usa busca semântica em listCnaes({ q: "ti" }) sobre o catálogo completo', async () => {
    const prisma = {};
    const client = {
      isEnabled: () => true,
      getBaseUrl: () => 'https://cnpj.example.test',
      getLastQuota: () => QUOTA,
      listCnaes: vi.fn().mockResolvedValue([
        { codigo: '6204000', descricao: 'Consultoria em tecnologia da informação' },
        { codigo: '2071100', descricao: 'Fabricação de tintas e vernizes' },
      ]),
    };

    const service = new CnpjCaptureService(
      prisma as unknown as PrismaService,
      client as unknown as CnpjApiClient,
    );

    const results = await service.listCnaes({ q: 'ti', limit: 10 });
    expect(client.listCnaes).toHaveBeenCalledWith();
    expect(results.map((item) => item.codigo)).toEqual(['6204000']);
  });

  it('envia múltiplos CNAEs principais e secundário em uma única chamada nativa', async () => {
    const prisma = {
      tenantLead: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const searchCnpjs = vi.fn().mockResolvedValueOnce({
      response: {
        paginacao: {
          limite: 10,
          total: 3,
          total_limitado: false,
          tem_proxima_pagina: false,
          tem_pagina_anterior: false,
          cursor_consulta_atual: null,
          cursor_pagina_atual: 'p1',
          proximo_cursor: null,
          cursor_anterior: null,
        },
        data: ['11111111000111', '22222222000122', '33333333000133'],
      },
      quota: QUOTA,
    });

    const client = {
      isEnabled: () => true,
      getBaseUrl: () => 'https://cnpj.example.test',
      getLastQuota: () => QUOTA,
      searchCnpjs,
      getCnpj: vi.fn(async (cnpj: string) => ({
        record: makeRecord(cnpj, `Empresa ${cnpj.slice(-4)}`),
        etag: '"e1"',
        cached304: false,
        quota: QUOTA,
      })),
    };

    const service = new CnpjCaptureService(
      prisma as unknown as PrismaService,
      client as unknown as CnpjApiClient,
    );

    const result = await service.search('tenant-1', {
      atividade_principal_id: '6201501,6203100',
      atividade_secundaria_id: '6204000',
      limite: 10,
    });

    expect(searchCnpjs).toHaveBeenCalledTimes(1);
    expect(searchCnpjs).toHaveBeenCalledWith(
      {
        atividade_principal_id: '6201501,6203100',
        atividade_secundaria_id: '6204000',
      },
      { limite: 10, cursor: undefined },
    );
    expect(result.items.map((item) => item.cnpj)).toEqual([
      '11111111000111',
      '22222222000122',
      '33333333000133',
    ]);
  });

  it('rejeita mais de 20 CNAEs principais e mais de 10 termos antes de chamar a API', async () => {
    const prisma = {};
    const client = {
      isEnabled: () => true,
      getBaseUrl: () => 'https://cnpj.example.test',
      getLastQuota: () => QUOTA,
      searchCnpjs: vi.fn(),
    };

    const service = new CnpjCaptureService(
      prisma as unknown as PrismaService,
      client as unknown as CnpjApiClient,
    );

    const vinteEUmCnaes = Array.from({ length: 21 }, (_, i) =>
      String(6200000 + i),
    ).join(',');

    await expect(
      service.search('tenant-1', {
        atividade_principal_id: vinteEUmCnaes,
      }),
    ).rejects.toMatchObject({ code: 'CNPJ_FILTER_INVALID' });

    const onzeTermos = Array.from({ length: 11 }, (_, i) => `SOLAR${i}`).join(
      ',',
    );
    await expect(
      service.search('tenant-1', { termo: onzeTermos }),
    ).rejects.toMatchObject({ code: 'CNPJ_FILTER_INVALID' });

    expect(client.searchCnpjs).not.toHaveBeenCalled();
  });

  it('filtra naturezas jurídicas por código ou descrição sem acento', async () => {
    const prisma = {};
    const client = {
      isEnabled: () => true,
      getBaseUrl: () => 'https://cnpj.example.test',
      getLastQuota: () => QUOTA,
      listLegalNatures: vi.fn().mockResolvedValue([
        { id: '2062', descricao: 'Sociedade Empresária Limitada' },
        { id: '2135', descricao: 'Empresário (Individual)' },
      ]),
    };

    const service = new CnpjCaptureService(
      prisma as unknown as PrismaService,
      client as unknown as CnpjApiClient,
    );

    expect(await service.listLegalNatures({ q: 'limitada' })).toEqual([
      { id: '2062', descricao: 'Sociedade Empresária Limitada' },
    ]);
    expect(await service.listLegalNatures({ q: '2135' })).toEqual([
      { id: '2135', descricao: 'Empresário (Individual)' },
    ]);
  });

  it('envia termo diretamente para a API e rejeita termo com menos de 3 letras', async () => {
    const prisma = {
      tenantLead: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const searchCnpjs = vi.fn().mockResolvedValueOnce({
      response: {
        paginacao: {
          limite: 10,
          total: 2,
          total_limitado: false,
          tem_proxima_pagina: false,
          tem_pagina_anterior: false,
          cursor_consulta_atual: null,
          cursor_pagina_atual: 'p1',
          proximo_cursor: null,
          cursor_anterior: null,
        },
        filtros_aplicados: { termo: 'SOLAR' },
        data: ['11111111000111', '22222222000122'],
      },
      quota: QUOTA,
    });

    const client = {
      isEnabled: () => true,
      getBaseUrl: () => 'https://cnpj.example.test',
      getLastQuota: () => QUOTA,
      searchCnpjs,
      getCnpj: vi.fn(async (cnpj: string) => ({
        record: makeRecord(cnpj, `Empresa ${cnpj.slice(-4)}`),
        etag: '"e1"',
        cached304: false,
        quota: QUOTA,
      })),
    };

    const service = new CnpjCaptureService(
      prisma as unknown as PrismaService,
      client as unknown as CnpjApiClient,
    );

    await expect(
      service.search('tenant-1', { termo: 'ab' }),
    ).rejects.toMatchObject({ code: 'CNPJ_TERM_TOO_SHORT' });

    const result = await service.search('tenant-1', {
      termo: 'SOLAR',
      limite: 10,
    });

    expect(searchCnpjs).toHaveBeenCalledTimes(1);
    expect(searchCnpjs).toHaveBeenCalledWith(
      { termo: 'SOLAR' },
      { limite: 10, cursor: undefined },
    );
    expect(result.items.map((item) => item.cnpj)).toEqual([
      '11111111000111',
      '22222222000122',
    ]);
    expect(result.filtersApplied.termo).toBe('SOLAR');
  });

  it('envia interruptores ligados como "true", omite desligados/enrich e não filtra items em memória', async () => {
    const prisma = {
      tenantLead: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const searchCnpjs = vi.fn().mockResolvedValueOnce({
      response: {
        paginacao: {
          limite: 20,
          total: 2,
          total_limitado: false,
          tem_proxima_pagina: false,
          tem_pagina_anterior: false,
          cursor_consulta_atual: null,
          cursor_pagina_atual: 'p1',
          proximo_cursor: null,
          cursor_anterior: null,
        },
        filtros_aplicados: { mei: 'true' },
        data: ['11111111000111', '22222222000122'],
      },
      quota: QUOTA,
    });

    const client = {
      isEnabled: () => true,
      getBaseUrl: () => 'https://cnpj.example.test',
      getLastQuota: () => QUOTA,
      searchCnpjs,
      getCnpj: vi.fn(async (cnpj: string) => {
        const base = makeRecord(cnpj, `Empresa ${cnpj.slice(-4)}`);
        // Mesmo com mei: 'Não' no mock de detalhe, o service NÃO deve descartar em memória.
        base.simples = { simples: 'Sim', mei: 'Não' };
        return { record: base, etag: '"e1"', cached304: false, quota: QUOTA };
      }),
    };

    const service = new CnpjCaptureService(
      prisma as unknown as PrismaService,
      client as unknown as CnpjApiClient,
    );

    const soloMei = await service.search('tenant-1', {
      somente_mei: true,
      excluir_mei: false,
      com_telefone: false,
      bairro: 'centro',
      ddd: '11',
      capital_social_min: 10000.5,
      enrich: true,
      limite: 20,
    });

    expect(searchCnpjs).toHaveBeenCalledTimes(1);
    const sentFilters = searchCnpjs.mock.calls[0][0] as Record<string, string>;
    expect(sentFilters).toEqual({
      somente_mei: 'true',
      bairro: 'centro',
      ddd: '11',
      capital_social_min: '10000.5',
    });
    expect(sentFilters).not.toHaveProperty('excluir_mei');
    expect(sentFilters).not.toHaveProperty('com_telefone');
    expect(sentFilters).not.toHaveProperty('enrich');
    expect(soloMei.items).toHaveLength(2);
    expect(soloMei.warnings).toEqual([]);
    expect(soloMei.filtersApplied).toEqual({ mei: 'true' });
  });

  it('rejeita combinações conflitantes antes de chamar a API', async () => {
    const prisma = {};
    const client = {
      isEnabled: () => true,
      getBaseUrl: () => 'https://cnpj.example.test',
      getLastQuota: () => QUOTA,
      searchCnpjs: vi.fn(),
    };

    const service = new CnpjCaptureService(
      prisma as unknown as PrismaService,
      client as unknown as CnpjApiClient,
    );

    await expect(
      service.search('tenant-1', { somente_mei: true, excluir_mei: true }),
    ).rejects.toMatchObject({ code: 'CNPJ_CONFLICTING_FILTERS' });
    await expect(
      service.search('tenant-1', {
        somente_simples: true,
        excluir_simples: true,
      }),
    ).rejects.toMatchObject({ code: 'CNPJ_CONFLICTING_FILTERS' });
    await expect(
      service.search('tenant-1', { somente_matriz: true, somente_filial: true }),
    ).rejects.toMatchObject({ code: 'CNPJ_CONFLICTING_FILTERS' });
    await expect(
      service.search('tenant-1', { somente_fixo: true, somente_celular: true }),
    ).rejects.toMatchObject({ code: 'CNPJ_CONFLICTING_FILTERS' });
    await expect(
      service.search('tenant-1', {
        capital_social_min: 50000,
        capital_social_max: 10000,
      }),
    ).rejects.toMatchObject({ code: 'CNPJ_CONFLICTING_FILTERS' });
    expect(client.searchCnpjs).not.toHaveBeenCalled();
  });
});
