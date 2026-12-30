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

  it('agrega buscas com múltiplos CNAEs principais e secundário separado, deduplicando CNPJs', async () => {
    const prisma = {
      tenantLead: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const searchCnpjs = vi
      .fn()
      .mockResolvedValueOnce({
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
          data: ['11111111000111', '22222222000122'],
        },
        quota: QUOTA,
      })
      .mockResolvedValueOnce({
        response: {
          paginacao: {
            limite: 10,
            total: 2,
            total_limitado: false,
            tem_proxima_pagina: false,
            tem_pagina_anterior: false,
            cursor_consulta_atual: null,
            cursor_pagina_atual: 'p2',
            proximo_cursor: null,
            cursor_anterior: null,
          },
          data: ['22222222000122', '33333333000133'],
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

    expect(searchCnpjs).toHaveBeenCalledTimes(2);
    expect(searchCnpjs).toHaveBeenNthCalledWith(
      1,
      {
        atividade_principal_id: '6201501',
        atividade_secundaria_id: '6204000',
      },
      { limite: 10 },
    );
    expect(searchCnpjs).toHaveBeenNthCalledWith(
      2,
      {
        atividade_principal_id: '6203100',
        atividade_secundaria_id: '6204000',
      },
      { limite: 10 },
    );
    expect(result.items.map((item) => item.cnpj)).toEqual([
      '11111111000111',
      '22222222000122',
      '33333333000133',
    ]);
    expect(
      result.warnings.some((warning) => /agregamos 2 buscas/i.test(warning)),
    ).toBe(true);
    expect(result.pagination.tem_proxima_pagina).toBe(false);
    expect(result.pagination.proximo_cursor).toBeNull();
  });

  it('rejeita mais de 10 combinações de CNAEs', async () => {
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
      service.search('tenant-1', {
        atividade_principal_id: '6201501,6203100,6204000,6209100',
        atividade_secundaria_id: '6311900,6319400,6391700',
      }),
    ).rejects.toMatchObject({ code: 'CNPJ_TOO_MANY_CNAE_COMBINATIONS' });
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

  it('expande termo em razao_social e nome_fantasia deduplicando CNPJs e rejeita termo < 3 letras', async () => {
    const prisma = {
      tenantLead: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const searchCnpjs = vi
      .fn()
      .mockResolvedValueOnce({
        response: {
          paginacao: {
            limite: 10,
            total: 1,
            total_limitado: false,
            tem_proxima_pagina: false,
            tem_pagina_anterior: false,
            cursor_consulta_atual: null,
            cursor_pagina_atual: 'p1',
            proximo_cursor: null,
            cursor_anterior: null,
          },
          data: ['11111111000111'],
        },
        quota: QUOTA,
      })
      .mockResolvedValueOnce({
        response: {
          paginacao: {
            limite: 10,
            total: 2,
            total_limitado: false,
            tem_proxima_pagina: false,
            tem_pagina_anterior: false,
            cursor_consulta_atual: null,
            cursor_pagina_atual: 'p2',
            proximo_cursor: null,
            cursor_anterior: null,
          },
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

    expect(searchCnpjs).toHaveBeenCalledTimes(2);
    expect(searchCnpjs).toHaveBeenNthCalledWith(
      1,
      { razao_social: 'SOLAR' },
      { limite: 10 },
    );
    expect(searchCnpjs).toHaveBeenNthCalledWith(
      2,
      { nome_fantasia: 'SOLAR' },
      { limite: 10 },
    );
    expect(result.items.map((item) => item.cnpj)).toEqual([
      '11111111000111',
      '22222222000122',
    ]);
    expect(result.filtersApplied.termo).toBe('SOLAR');
    expect(
      result.warnings.some((warning) => /agregamos 2 buscas/i.test(warning)),
    ).toBe(true);
  });

  it('aplica pós-filtros adicionais, exige filtro base e agrega múltiplos CEPs', async () => {
    const prisma = {
      tenantLead: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const searchCnpjs = vi
      .fn()
      .mockResolvedValueOnce({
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
          data: ['11111111000111', '22222222000122'],
        },
        quota: QUOTA,
      })
      .mockResolvedValueOnce({
        response: {
          paginacao: {
            limite: 10,
            total: 1,
            total_limitado: false,
            tem_proxima_pagina: false,
            tem_pagina_anterior: false,
            cursor_consulta_atual: null,
            cursor_pagina_atual: 'p2',
            proximo_cursor: null,
            cursor_anterior: null,
          },
          data: ['33333333000133'],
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
        if (cnpj === '11111111000111') {
          base.capital_social = '200000.00';
          base.simples = { simples: 'Sim', mei: 'Não' };
          base.estabelecimento = {
            ...base.estabelecimento,
            tipo: 'Matriz',
            bairro: 'CENTRO',
            ddd1: '11',
            telefone1: '998887777',
            email: 'ok@empresa.test',
          };
        } else if (cnpj === '22222222000122') {
          base.capital_social = '10000.00';
          base.simples = { simples: 'Sim', mei: 'Sim' };
          base.estabelecimento = {
            ...base.estabelecimento,
            tipo: 'Filial',
            bairro: 'PINHEIROS',
            ddd1: '31',
            telefone1: '32220000',
            email: null,
          };
        } else {
          base.capital_social = '150000.00';
          base.simples = { simples: 'Sim', mei: 'Não' };
          base.estabelecimento = {
            ...base.estabelecimento,
            tipo: 'Matriz',
            bairro: 'CENTRO',
            ddd1: '11',
            telefone1: '988886666',
            email: 'tres@empresa.test',
          };
        }
        return { record: base, etag: '"e1"', cached304: false, quota: QUOTA };
      }),
    };

    const service = new CnpjCaptureService(
      prisma as unknown as PrismaService,
      client as unknown as CnpjApiClient,
    );

    // Só pós-filtro sem filtro base deve rejeitar
    await expect(
      service.search('tenant-1', { somente_mei: true }),
    ).rejects.toMatchObject({ code: 'CNPJ_FILTER_REQUIRED' });

    const result = await service.search('tenant-1', {
      cep: '01001000,30140071',
      bairro: 'centro',
      ddd: '11',
      capital_social_min: 100_000,
      excluir_mei: true,
      somente_matriz: true,
      somente_celular: true,
      com_email: true,
      limite: 10,
    });

    expect(searchCnpjs).toHaveBeenCalledTimes(2);
    expect(result.items.map((item) => item.cnpj)).toEqual([
      '11111111000111',
      '33333333000133',
    ]);
    expect(
      result.warnings.some((warning) => /Filtros aplicados após consulta/i.test(warning)),
    ).toBe(true);
  });
});
