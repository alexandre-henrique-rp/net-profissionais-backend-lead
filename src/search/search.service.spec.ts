import { ValidationPipe, type ArgumentMetadata } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { validationPipeOptions } from '../common/validation.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { SearchQueryDto } from './dto/search-query.dto.js';
import { cortarNoTeto, SearchService } from './search.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const OUTRO_USER_ID = '77777777-7777-4777-8777-777777777777';
const TENANT_LEAD_ID = '55555555-5555-4555-8555-555555555555';
const EVENT_ID = '66666666-6666-4666-8666-666666666666';
const TASK_ID = '44444444-4444-4444-8444-444444444444';
const PAGE_ID = '33333333-3333-4333-8333-333333333333';

const adminUser: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-admin',
  role: 'ADMIN',
  operationalRole: 'ADMIN',
};

const sellerUser: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-vendedor',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

const captorUser: AuthUser = {
  userId: OUTRO_USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-captador',
  role: 'USUARIO',
  operationalRole: 'CAPTADOR',
};

const financeUser: AuthUser = {
  userId: OUTRO_USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-financeiro',
  role: 'USUARIO',
  operationalRole: 'FINANCEIRO',
};

const LEAD_ROW = {
  id: TENANT_LEAD_ID,
  lead: {
    companyName: 'Solar Tech',
    tradeName: 'Solar',
    contacts: [{ name: 'Maria da Silva' }],
  },
  stage: { name: 'Proposta' },
  assignedUser: { name: 'Ana Vendedora' },
};

const EVENT_ROW = {
  id: EVENT_ID,
  title: 'Reunião Solar Tech',
  startsAt: new Date('2026-12-20T13:00:00.000Z'),
  scope: 'GENERAL' as const,
  ownerUserId: USER_ID,
  owner: { name: 'Ana Vendedora' },
};

const TASK_ROW = {
  id: TASK_ID,
  title: 'Enviar proposta Solar',
  dueAt: new Date('2026-12-21T13:00:00.000Z'),
  page: { id: PAGE_ID, name: 'Implantação' },
};

/** Argumentos do `findMany` de cada grupo, na ordem das chamadas. */
function argsDe(mock: {
  mock: { calls: unknown[][] };
}): Record<string, unknown> {
  return mock.mock.calls[0]?.[0] as Record<string, unknown>;
}

describe('SearchService', () => {
  let prisma: {
    tenantLead: { findMany: ReturnType<typeof vi.fn> };
    agendaEvent: { findMany: ReturnType<typeof vi.fn> };
    task: { findMany: ReturnType<typeof vi.fn> };
  };
  let service: SearchService;

  beforeEach(() => {
    prisma = {
      tenantLead: { findMany: vi.fn().mockResolvedValue([LEAD_ROW]) },
      agendaEvent: { findMany: vi.fn().mockResolvedValue([EVENT_ROW]) },
      task: { findMany: vi.fn().mockResolvedValue([TASK_ROW]) },
    };

    service = new SearchService(prisma as unknown as PrismaService);
  });

  it('devolve os três grupos numa chamada só @spec:AC-410', async () => {
    const resposta = await service.search(adminUser, { q: 'solar' });

    expect(resposta.leads).toEqual([
      {
        id: TENANT_LEAD_ID,
        company_name: 'Solar Tech',
        trade_name: 'Solar',
        contact_name: 'Maria da Silva',
        stage_name: 'Proposta',
        assigned_user_name: 'Ana Vendedora',
      },
    ]);
    expect(resposta.agenda).toEqual([
      {
        id: EVENT_ID,
        title: 'Reunião Solar Tech',
        starts_at: EVENT_ROW.startsAt,
        owner_name: 'Ana Vendedora',
        scope: 'GENERAL',
        owner_user_id: USER_ID,
      },
    ]);
    expect(resposta.tarefas).toEqual([
      {
        id: TASK_ID,
        title: 'Enviar proposta Solar',
        page_id: PAGE_ID,
        page_name: 'Implantação',
        due_at: TASK_ROW.dueAt,
      },
    ]);
  });

  it('escapa os curingas do ILIKE e mantém os contatos no tenant @spec:AC-414', async () => {
    await service.search(adminUser, { q: '100%_solar' });

    const where = argsDe(prisma.tenantLead.findMany).where as {
      lead: { is: { OR: Array<Record<string, unknown>> } };
    };

    expect(where.lead.is.OR).toContainEqual({
      companyName: { contains: '100\\%\\_solar', mode: 'insensitive' },
    });
    expect(where.lead.is.OR).toContainEqual({
      contacts: {
        some: {
          tenantId: TENANT_ID,
          name: { contains: '100\\%\\_solar', mode: 'insensitive' },
        },
      },
    });
    expect(
      (argsDe(prisma.agendaEvent.findMany).where as { title: unknown }).title,
    ).toEqual({ contains: '100\\%\\_solar', mode: 'insensitive' });
    expect(
      (argsDe(prisma.task.findMany).where as { title: unknown }).title,
    ).toEqual({ contains: '100\\%\\_solar', mode: 'insensitive' });
  });

  describe('escopo por papel', () => {
    it('vendedor só encontra a própria carteira e as próprias tarefas @spec:AC-413', async () => {
      await service.search(sellerUser, { q: 'solar' });

      expect(argsDe(prisma.tenantLead.findMany).where).toMatchObject({
        tenantId: TENANT_ID,
        assignedUserId: USER_ID,
      });
      expect(argsDe(prisma.task.findMany).where).toMatchObject({
        tenantId: TENANT_ID,
        assigneeId: USER_ID,
        page: { members: { some: { userId: USER_ID } } },
      });
    });

    it('captador tem o mesmo escopo restrito do vendedor @spec:AC-413', async () => {
      await service.search(captorUser, { q: 'solar' });

      expect(argsDe(prisma.tenantLead.findMany).where).toMatchObject({
        assignedUserId: OUTRO_USER_ID,
      });
      expect(argsDe(prisma.task.findMany).where).toMatchObject({
        assigneeId: OUTRO_USER_ID,
        page: { members: { some: { userId: OUTRO_USER_ID } } },
      });
    });

    it('administrador vê a corporação inteira, sem filtro de responsável @spec:AC-413', async () => {
      await service.search(adminUser, { q: 'solar' });

      const leads = argsDe(prisma.tenantLead.findMany).where as Record<
        string,
        unknown
      >;
      const tarefas = argsDe(prisma.task.findMany).where as Record<
        string,
        unknown
      >;

      expect(leads).not.toHaveProperty('assignedUserId');
      expect(leads).toMatchObject({ tenantId: TENANT_ID });
      expect(tarefas).not.toHaveProperty('assigneeId');
      expect(tarefas).toMatchObject({ tenantId: TENANT_ID });
    });

    it('o Financeiro encontra o Pool e os negócios ganhos do tenant, sem limitar à carteira @spec:AC-474', async () => {
      const financeUser: AuthUser = {
        ...sellerUser,
        sessionId: 'sess-financeiro',
        operationalRole: 'FINANCEIRO',
      };

      await service.search(financeUser, { q: 'solar' });

      const leads = argsDe(prisma.tenantLead.findMany).where as Record<
        string,
        unknown
      >;
      expect(leads).not.toHaveProperty('assignedUserId');
      expect(leads).toMatchObject({
        tenantId: TENANT_ID,
        OR: [
          { status: { in: ['AVAILABLE', 'RETURNED_TO_POOL'] } },
          {
            wonAt: { not: null },
            status: { not: 'LOST' },
            stage: {
              isLostStage: false,
              OR: [
                { ownerId: null, code: '6_fechado_ganho' },
                { ownerId: { not: null }, canonicalCode: '6_fechado_ganho' },
              ],
            },
          },
        ],
      });
    });

    it('vendedor busca na agenda geral e na própria agenda pessoal @spec:AC-413', async () => {
      await service.search(sellerUser, { q: 'solar' });

      const agenda = argsDe(prisma.agendaEvent.findMany).where as Record<
        string,
        unknown
      >;

      expect(agenda).toEqual({
        tenantId: TENANT_ID,
        deletedAt: null,
        OR: [
          { scope: 'GENERAL' },
          { scope: 'PERSONAL', ownerUserId: USER_ID },
        ],
        title: { contains: 'solar', mode: 'insensitive' },
      });
    });

    it('financeiro busca somente na própria agenda pessoal (sem agenda geral) @spec:AC-413', async () => {
      await service.search(financeUser, { q: 'solar' });

      const agenda = argsDe(prisma.agendaEvent.findMany).where as Record<
        string,
        unknown
      >;

      expect(agenda).toEqual({
        tenantId: TENANT_ID,
        deletedAt: null,
        scope: 'PERSONAL',
        ownerUserId: OUTRO_USER_ID,
        title: { contains: 'solar', mode: 'insensitive' },
      });
    });

    it('admin busca em todos os escopos da corporação @spec:AC-413', async () => {
      await service.search(adminUser, { q: 'solar' });

      const agenda = argsDe(prisma.agendaEvent.findMany).where as Record<
        string,
        unknown
      >;

      expect(agenda).toEqual({
        tenantId: TENANT_ID,
        deletedAt: null,
        title: { contains: 'solar', mode: 'insensitive' },
      });
    });
  });

  describe('limites', () => {
    it('aplica o limite padrão de 5 por grupo @spec:AC-411', async () => {
      await service.search(adminUser, { q: 'solar' });

      expect(argsDe(prisma.tenantLead.findMany).take).toBe(5);
      expect(argsDe(prisma.agendaEvent.findMany).take).toBe(5);
      expect(argsDe(prisma.task.findMany).take).toBe(5);
    });

    it('aceita o limite pedido, até o teto de 10 @spec:AC-411', async () => {
      await service.search(adminUser, { q: 'solar', limit: 10 });

      expect(argsDe(prisma.tenantLead.findMany).take).toBe(10);
      expect(argsDe(prisma.agendaEvent.findMany).take).toBe(10);
      expect(argsDe(prisma.task.findMany).take).toBe(10);
    });

    it('corta a resposta inteira em 20 itens, na ordem leads, agenda e tarefas @spec:AC-411', () => {
      const grupos = {
        leads: Array.from({ length: 10 }, (_, i) => ({ id: `lead-${i}` })),
        agenda: Array.from({ length: 10 }, (_, i) => ({ id: `evento-${i}` })),
        tarefas: Array.from({ length: 10 }, (_, i) => ({ id: `tarefa-${i}` })),
      };

      const cortado = cortarNoTeto(grupos as never) as unknown as typeof grupos;

      expect(cortado.leads).toHaveLength(10);
      expect(cortado.agenda).toHaveLength(10);
      expect(cortado.tarefas).toHaveLength(0);
    });

    it('não corta quando a soma já cabe no teto @spec:AC-411', () => {
      const grupos = {
        leads: [{ id: 'lead-1' }],
        agenda: [{ id: 'evento-1' }],
        tarefas: [{ id: 'tarefa-1' }],
      };

      expect(cortarNoTeto(grupos as never)).toEqual(grupos);
    });
  });

  describe('validação do termo', () => {
    const pipe = new ValidationPipe(validationPipeOptions);
    const metadata: ArgumentMetadata = {
      type: 'query',
      metatype: SearchQueryDto,
    };

    async function validar(
      query: Record<string, unknown>,
    ): Promise<SearchQueryDto> {
      return (await pipe.transform(query, metadata)) as SearchQueryDto;
    }

    it('recusa termo com menos de 2 caracteres @spec:AC-412', async () => {
      await expect(validar({ q: 's' })).rejects.toThrow();
      await expect(validar({ q: '' })).rejects.toThrow();
    });

    it('recusa termo com mais de 120 caracteres @spec:AC-412', async () => {
      await expect(validar({ q: 'a'.repeat(121) })).rejects.toThrow();
    });

    it('recusa limite acima do teto de 10 @spec:AC-411', async () => {
      await expect(validar({ q: 'solar', limit: 11 })).rejects.toThrow();
    });

    it('aceita o termo válido e converte o limite em número @spec:AC-412', async () => {
      const dto = await validar({ q: 'solar', limit: '7' });

      expect(dto.q).toBe('solar');
      expect(dto.limit).toBe(7);
    });
  });
});
