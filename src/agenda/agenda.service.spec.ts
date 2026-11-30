import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { RealtimeEventsService } from '../realtime/realtime-events.service.js';
import { AgendaService } from './agenda.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const OUTRO_USUARIO_ID = '33333333-3333-4333-8333-333333333333';
const EVENTO_ID = '44444444-4444-4444-8444-444444444444';
const LEAD_ID = '55555555-5555-4555-8555-555555555555';

const INICIO = '2026-11-28T17:00:00.000Z';
const FIM = '2026-11-28T18:00:00.000Z';

const vendedor: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-1',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

const administrador: AuthUser = {
  ...vendedor,
  userId: OUTRO_USUARIO_ID,
  sessionId: 'sess-2',
  role: 'ADMIN',
  operationalRole: 'ADMIN',
};

/** Evento do banco como o `include` do serviço resolve. */
function evento(overrides: Record<string, unknown> = {}) {
  return {
    id: EVENTO_ID,
    tenantId: TENANT_ID,
    ownerUserId: USER_ID,
    tenantLeadId: null,
    title: 'Reunião com Solar Villa',
    description: null,
    location: null,
    startsAt: new Date(INICIO),
    endsAt: new Date(FIM),
    createdAt: new Date('2026-11-20T12:00:00.000Z'),
    updatedAt: new Date('2026-11-20T12:00:00.000Z'),
    owner: { id: USER_ID, name: 'Ana Vendedora', colorHex: '#4f46e5' },
    ...overrides,
  };
}

/** Extrai o erro de negócio lançado. */
async function catchBusinessError(
  promise: Promise<unknown>,
): Promise<BusinessException> {
  const resultado = await promise.then(
    () => undefined,
    (error: unknown) => error,
  );

  expect(resultado).toBeInstanceOf(BusinessException);

  return resultado as BusinessException;
}

describe('AgendaService', () => {
  let prisma: {
    agendaEvent: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    user: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    tenantLead: { findFirst: ReturnType<typeof vi.fn> };
  };
  let service: AgendaService;
  let realtime: { emit: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    prisma = {
      agendaEvent: {
        findMany: vi.fn().mockResolvedValue([evento()]),
        findFirst: vi.fn().mockResolvedValue(evento()),
        create: vi
          .fn()
          .mockImplementation(
            async ({ data }: { data: Record<string, unknown> }) => evento(data),
          ),
        update: vi
          .fn()
          .mockImplementation(
            async ({ data }: { data: Record<string, unknown> }) => evento(data),
          ),
        delete: vi.fn().mockResolvedValue({}),
      },
      user: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue({ colorHex: '#4f46e5' }),
        update: vi.fn().mockResolvedValue({}),
      },
      tenantLead: { findFirst: vi.fn().mockResolvedValue({ id: LEAD_ID }) },
    };

    realtime = { emit: vi.fn() };
    service = new AgendaService(
      prisma as unknown as PrismaService,
      realtime as unknown as RealtimeEventsService,
    );
  });

  describe('list', () => {
    it('devolve os eventos do tenant no período @spec:AC-262', async () => {
      const resultado = await service.list(vendedor, {
        from: '2026-11-24T00:00:00.000Z',
        to: '2026-11-29T00:00:00.000Z',
      });

      expect(prisma.agendaEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ tenantId: TENANT_ID }),
        }),
      );
      expect(resultado[0].owner.color_hex).toBe('#4f46e5');
      expect(resultado[0].starts_at).toEqual(new Date(INICIO));
    });

    it('devolve os eventos do dia quando o período é o dia @spec:AC-268', async () => {
      await service.list(vendedor, {
        from: '2026-11-28T03:00:00.000Z',
        to: '2026-11-29T03:00:00.000Z',
      });

      expect(prisma.agendaEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            startsAt: {
              gte: new Date('2026-11-28T03:00:00.000Z'),
              lt: new Date('2026-11-29T03:00:00.000Z'),
            },
          }),
        }),
      );
    });

    it('filtra pelos eventos de um lead @spec:AC-267', async () => {
      await service.list(vendedor, { tenant_lead_id: LEAD_ID });

      expect(prisma.agendaEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ tenantLeadId: LEAD_ID }),
        }),
      );
    });
  });

  describe('create', () => {
    it('cria o evento com o dono sendo quem criou @spec:AC-265', async () => {
      const criado = await service.create(vendedor, {
        title: 'Reunião com Solar Villa',
        starts_at: INICIO,
        ends_at: FIM,
        tenant_lead_id: LEAD_ID,
      });

      expect(prisma.agendaEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            tenantId: TENANT_ID,
            ownerUserId: USER_ID,
            tenantLeadId: LEAD_ID,
            title: 'Reunião com Solar Villa',
          }),
        }),
      );
      expect(criado.owner.id).toBe(USER_ID);
    });

    it('recusa evento que termina antes de começar @spec:AC-264', async () => {
      const error = await catchBusinessError(
        service.create(vendedor, {
          title: 'Reunião',
          starts_at: FIM,
          ends_at: INICIO,
        }),
      );

      expect(error.getStatus()).toBe(400);
      expect(error.code).toBe('INVALID_RANGE');
      expect(prisma.agendaEvent.create).not.toHaveBeenCalled();
    });

    it('recusa lead de outra corporação @spec:AC-267', async () => {
      prisma.tenantLead.findFirst.mockResolvedValue(null);

      const error = await catchBusinessError(
        service.create(vendedor, {
          title: 'Reunião',
          starts_at: INICIO,
          ends_at: FIM,
          tenant_lead_id: LEAD_ID,
        }),
      );

      expect(error.getStatus()).toBe(404);
      expect(error.code).toBe('LEAD_NOT_FOUND');
    });
  });

  describe('update e remove', () => {
    it('deixa o dono editar o próprio evento @spec:AC-266', async () => {
      const atualizado = await service.update(vendedor, EVENTO_ID, {
        title: 'Reunião remarcar',
      });

      expect(prisma.agendaEvent.update).toHaveBeenCalled();
      expect(atualizado.title).toBe('Reunião remarcar');
    });

    it('recusa a edição por outra pessoa @spec:AC-266', async () => {
      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({ ownerUserId: OUTRO_USUARIO_ID }),
      );

      const erroEdicao = await catchBusinessError(
        service.update(vendedor, EVENTO_ID, { title: 'Não é meu' }),
      );
      const erroExclusao = await catchBusinessError(
        service.remove(vendedor, EVENTO_ID),
      );

      expect(erroEdicao.getStatus()).toBe(403);
      expect(erroEdicao.code).toBe('FORBIDDEN');
      expect(erroExclusao.getStatus()).toBe(403);
      expect(prisma.agendaEvent.update).not.toHaveBeenCalled();
    });

    it('deixa o Administrador editar evento de outra pessoa @spec:AC-266', async () => {
      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({ ownerUserId: USER_ID }),
      );

      await service.update(administrador, EVENTO_ID, { title: 'Reagendado' });

      expect(prisma.agendaEvent.update).toHaveBeenCalled();
    });
  });

  describe('people', () => {
    it('atribui a cor de quem ainda não tem, sem repetir @spec:AC-263', async () => {
      prisma.user.findMany.mockResolvedValue([
        { id: USER_ID, name: 'Ana Vendedora', colorHex: null },
        { id: OUTRO_USUARIO_ID, name: 'Vitor Almeida', colorHex: '#4f46e5' },
      ]);
      prisma.user.findFirst.mockResolvedValue({ colorHex: null });

      const pessoas = await service.people(vendedor);

      expect(pessoas[0].color_hex).toBe('#2563eb');
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: USER_ID },
        data: { colorHex: '#2563eb' },
      });
    });
  });
});
