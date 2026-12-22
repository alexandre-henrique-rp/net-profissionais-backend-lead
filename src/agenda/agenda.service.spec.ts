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
const PARTICIPANT_ID = '66666666-6666-4666-8666-666666666666';

const PESSOAS = {
  [USER_ID]: {
    id: USER_ID,
    name: 'Ana Vendedora',
    colorHex: '#4f46e5',
    operationalRole: 'VENDEDOR',
  },
  [OUTRO_USUARIO_ID]: {
    id: OUTRO_USUARIO_ID,
    name: 'Vitor Administrador',
    colorHex: '#2563eb',
    operationalRole: 'ADMIN',
  },
  [PARTICIPANT_ID]: {
    id: PARTICIPANT_ID,
    name: 'Maria Vendedora',
    colorHex: '#059669',
    operationalRole: 'VENDEDOR',
  },
} as const;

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

const participante: AuthUser = {
  ...vendedor,
  userId: PARTICIPANT_ID,
  sessionId: 'sess-3',
};

const financeiro: AuthUser = {
  ...vendedor,
  userId: PARTICIPANT_ID,
  sessionId: 'sess-4',
  operationalRole: 'FINANCEIRO',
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
    videoUrl: null,
    completedAt: null,
    startsAt: new Date(INICIO),
    endsAt: new Date(FIM),
    createdAt: new Date('2026-11-20T12:00:00.000Z'),
    updatedAt: new Date('2026-11-20T12:00:00.000Z'),
    owner: { id: USER_ID, name: 'Ana Vendedora', colorHex: '#4f46e5' },
    participants: [],
    ...overrides,
  };
}

/** Simula o `include` aninhado de participantes nas escritas do Prisma. */
function eventoComDados(data: Record<string, unknown>) {
  const participantes = (
    data.participants as { create?: { userId: string }[] } | undefined
  )?.create;

  return evento({
    ...data,
    participants: (participantes ?? []).map(({ userId }) => ({
      user: PESSOAS[userId as keyof typeof PESSOAS],
    })),
  });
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
            async ({ data }: { data: Record<string, unknown> }) =>
              eventoComDados(data),
          ),
        update: vi
          .fn()
          .mockImplementation(
            async ({ data }: { data: Record<string, unknown> }) =>
              eventoComDados(data),
          ),
        delete: vi.fn().mockResolvedValue({}),
      },
      user: {
        findMany: vi.fn().mockResolvedValue(Object.values(PESSOAS)),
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
    it('devolve os eventos do tenant no período com projeção enxuta @spec:AC-262', async () => {
      const resultado = await service.list(vendedor, {
        from: '2026-11-24T00:00:00.000Z',
        to: '2026-11-29T00:00:00.000Z',
      });

      expect(prisma.agendaEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ tenantId: TENANT_ID }),
          select: expect.objectContaining({
            id: true,
            title: true,
            startsAt: true,
            endsAt: true,
          }),
        }),
      );
      const consulta = prisma.agendaEvent.findMany.mock.calls[0][0] as {
        select: Record<string, unknown> & {
          participants: {
            select: { user: { select: Record<string, unknown> } };
          };
        };
      };
      expect(consulta.select).not.toHaveProperty('location');
      expect(consulta.select).not.toHaveProperty('videoUrl');
      expect(
        consulta.select.participants.select.user.select,
      ).not.toHaveProperty('colorHex');
      expect(
        consulta.select.participants.select.user.select,
      ).not.toHaveProperty('operationalRole');
      expect(resultado[0].owner.color_hex).toBe('#4f46e5');
      expect(resultado[0].starts_at).toEqual(new Date(INICIO));
      expect(resultado[0]).toMatchObject({
        subtasks_count: 0,
        comments_count: 0,
        attachments_count: 0,
      });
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

    it('salva um evento válido para vendedor e Administrador @spec:AC-296', async () => {
      for (const usuario of [vendedor, administrador]) {
        await service.create(usuario, {
          title: 'Reunião de fechamento',
          location: 'Sala 3',
          starts_at: INICIO,
          ends_at: FIM,
        });
      }

      expect(prisma.agendaEvent.create).toHaveBeenCalledTimes(2);
      expect(
        prisma.agendaEvent.create.mock.calls.map(
          ([{ data }]) => data.ownerUserId,
        ),
      ).toEqual([USER_ID, OUTRO_USUARIO_ID]);
    });

    it('inclui apenas dono e participantes escolhidos sem repetir @spec:AC-297', async () => {
      const criado = await service.create(vendedor, {
        title: 'Reunião com o time',
        starts_at: INICIO,
        ends_at: FIM,
        participant_ids: [PARTICIPANT_ID, PARTICIPANT_ID],
      });

      const criacao = prisma.agendaEvent.create.mock.calls[0][0] as {
        data: { participants: { create: { userId: string }[] } };
      };
      const ids = criacao.data.participants.create.map(
        (participante) => participante.userId,
      );

      expect(ids).toHaveLength(2);
      expect(new Set(ids)).toEqual(new Set([USER_ID, PARTICIPANT_ID]));
      expect(ids).not.toContain(OUTRO_USUARIO_ID);
      expect(criado.participants).toHaveLength(2);
    });

    it('inclui administrador apenas quando selecionado explicitamente em participant_ids', async () => {
      const criado = await service.create(vendedor, {
        title: 'Reunião com diretoria',
        starts_at: INICIO,
        ends_at: FIM,
        participant_ids: [OUTRO_USUARIO_ID],
      });

      const criacao = prisma.agendaEvent.create.mock.calls[0][0] as {
        data: { participants: { create: { userId: string }[] } };
      };
      const ids = criacao.data.participants.create.map(
        (participante) => participante.userId,
      );

      expect(ids).toHaveLength(2);
      expect(new Set(ids)).toEqual(new Set([USER_ID, OUTRO_USUARIO_ID]));
      expect(criado.participants).toHaveLength(2);
    });

    it('recusa participante que não é usuário ativo da empresa @spec:AC-298', async () => {
      const error = await catchBusinessError(
        service.create(vendedor, {
          title: 'Reunião com outra empresa',
          starts_at: INICIO,
          ends_at: FIM,
          participant_ids: ['77777777-7777-4777-8777-777777777777'],
        }),
      );

      expect(error.getStatus()).toBe(400);
      expect(error.code).toBe('INVALID_PARTICIPANTS');
      expect(prisma.agendaEvent.create).not.toHaveBeenCalled();
    });

    it('persiste endereço e link de vídeo opcionais @spec:AC-300', async () => {
      const criado = await service.create(vendedor, {
        title: 'Reunião por vídeo',
        location: 'Sala 3',
        video_url: 'https://meet.google.com/abc-defg-hij',
        starts_at: INICIO,
        ends_at: FIM,
      });

      expect(criado.location).toBe('Sala 3');
      expect(criado.video_url).toBe('https://meet.google.com/abc-defg-hij');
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

    it('a exclusão é lógica e a listagem filtra o evento excluído @spec:AC-423', async () => {
      const removido = await service.remove(vendedor, EVENTO_ID);

      expect(removido).toEqual({ deleted: true, id: EVENTO_ID });
      expect(prisma.agendaEvent.update).toHaveBeenCalledWith({
        where: { id: EVENTO_ID },
        data: { deletedAt: expect.any(Date) },
      });
      expect(prisma.agendaEvent.delete).not.toHaveBeenCalled();
      expect(realtime.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'agenda.changed',
          payload: { id: EVENTO_ID, deleted: true },
        }),
      );

      await service.list(vendedor, {});

      const listagem = prisma.agendaEvent.findMany.mock.calls.at(-1)?.[0] as {
        where: Record<string, unknown>;
      };

      expect(listagem.where).toMatchObject({
        tenantId: TENANT_ID,
        deletedAt: null,
      });
    });

    it('restaurar devolve o evento para a agenda @spec:AC-424', async () => {
      const restaurado = await service.restore(vendedor, EVENTO_ID);

      expect(prisma.agendaEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: EVENTO_ID },
          data: { deletedAt: null },
        }),
      );
      expect(restaurado.id).toBe(EVENTO_ID);
      expect(realtime.emit).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'agenda.changed' }),
      );
    });

    it('só o dono ou o Administrador restaura o evento @spec:AC-426', async () => {
      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({ ownerUserId: OUTRO_USUARIO_ID }),
      );

      const erro = await catchBusinessError(
        service.restore(vendedor, EVENTO_ID),
      );

      expect(erro.getStatus()).toBe(403);
      expect(erro.code).toBe('FORBIDDEN');
    });

    it('sincroniza participantes na edição mantendo dono sem forçar admins @spec:AC-297', async () => {
      await service.update(vendedor, EVENTO_ID, {
        participant_ids: [PARTICIPANT_ID],
      });

      const edicao = prisma.agendaEvent.update.mock.calls[0][0] as {
        data: { participants: { create: { userId: string }[] } };
      };
      const ids = edicao.data.participants.create.map(
        (participante) => participante.userId,
      );

      expect(new Set(ids)).toEqual(new Set([USER_ID, PARTICIPANT_ID]));
      expect(ids).not.toContain(OUTRO_USUARIO_ID);
      expect(edicao.data.participants).toHaveProperty('deleteMany');
    });
  });

  describe('concluir e reabrir', () => {
    const CONCLUIDO_EM = new Date('2026-12-05T13:00:00.000Z');

    it('deixa o dono concluir e grava completedAt @spec:AC-317', async () => {
      const resposta = await service.complete(vendedor, EVENTO_ID);

      const chamada = prisma.agendaEvent.update.mock.calls[0][0] as {
        where: { id: string };
        data: { completedAt: Date };
      };

      expect(chamada.where.id).toBe(EVENTO_ID);
      expect(chamada.data.completedAt).toBeInstanceOf(Date);
      expect(resposta.completed_at).toBeInstanceOf(Date);
      expect(realtime.emit).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'agenda.changed' }),
      );
    });

    it('deixa o Administrador concluir evento de outra pessoa @spec:AC-317', async () => {
      const resposta = await service.complete(administrador, EVENTO_ID);

      expect(resposta.completed_at).toBeInstanceOf(Date);
    });

    it('concluir de novo mantém a data original @spec:AC-317', async () => {
      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({ completedAt: CONCLUIDO_EM }),
      );

      const resposta = await service.complete(vendedor, EVENTO_ID);

      expect(resposta.completed_at).toEqual(CONCLUIDO_EM);
    });

    it('recusa concluir e reabrir por quem não é dono nem Administrador @spec:AC-318', async () => {
      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({ ownerUserId: OUTRO_USUARIO_ID }),
      );

      const erroConcluir = await catchBusinessError(
        service.complete(vendedor, EVENTO_ID),
      );
      const erroReabrir = await catchBusinessError(
        service.reopen(vendedor, EVENTO_ID),
      );

      expect(erroConcluir.getStatus()).toBe(403);
      expect(erroConcluir.code).toBe('FORBIDDEN');
      expect(erroReabrir.getStatus()).toBe(403);
      expect(prisma.agendaEvent.update).not.toHaveBeenCalled();
    });

    it('desfaz a conclusão e volta completed_at a nulo @spec:AC-319', async () => {
      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({ completedAt: CONCLUIDO_EM }),
      );

      const resposta = await service.reopen(vendedor, EVENTO_ID);

      const chamada = prisma.agendaEvent.update.mock.calls[0][0] as {
        data: { completedAt: Date | null };
      };

      expect(chamada.data.completedAt).toBeNull();
      expect(resposta.completed_at).toBeNull();
    });
  });

  describe('evento concluído não reagenda', () => {
    it('recusa mudar o horário de evento concluído @spec:AC-324', async () => {
      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({ completedAt: new Date('2026-11-28T19:00:00.000Z') }),
      );

      const erro = await catchBusinessError(
        service.update(vendedor, EVENTO_ID, {
          starts_at: '2026-11-29T17:00:00.000Z',
          ends_at: '2026-11-29T18:00:00.000Z',
        }),
      );

      expect(erro.getStatus()).toBe(409);
      expect(erro.code).toBe('EVENT_COMPLETED');
      expect(prisma.agendaEvent.update).not.toHaveBeenCalled();
    });

    it('aceita editar outros campos de evento concluído com o mesmo horário @spec:AC-324', async () => {
      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({ completedAt: new Date('2026-11-28T19:00:00.000Z') }),
      );

      await service.update(vendedor, EVENTO_ID, {
        title: 'Novo título',
        starts_at: INICIO,
        ends_at: FIM,
      });

      expect(prisma.agendaEvent.update).toHaveBeenCalled();
    });
  });

  describe('people', () => {
    it('atribui a cor de quem ainda não tem em paralelo, sem repetir @spec:AC-263', async () => {
      prisma.user.findMany.mockResolvedValue([
        { id: USER_ID, name: 'Ana Vendedora', colorHex: null },
        { id: PARTICIPANT_ID, name: 'Carlos Dias', colorHex: null },
        { id: OUTRO_USUARIO_ID, name: 'Vitor Almeida', colorHex: '#4f46e5' },
      ]);
      prisma.user.findFirst.mockResolvedValue({ colorHex: null });

      const pessoas = await service.people(vendedor);

      expect(pessoas[0].color_hex).toBe('#2563eb');
      expect(pessoas[1].color_hex).toBe('#0284c7');
      expect(prisma.user.update).toHaveBeenCalledTimes(2);
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: USER_ID },
        data: { colorHex: '#2563eb' },
      });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: PARTICIPANT_ID },
        data: { colorHex: '#0284c7' },
      });
    });

    it('oferece somente usuários ativos e informa o papel @spec:AC-297', async () => {
      const pessoas = await service.people(vendedor);

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tenantId: TENANT_ID, status: 'ACTIVE' },
        }),
      );
      expect(pessoas[0]).toHaveProperty('operational_role');
    });
  });

  describe('aviso ao cliente', () => {
    it('grava notify_client na criação e na edição @spec:AC-395', async () => {
      await service.create(vendedor, {
        title: 'Reunião com Solar Villa',
        starts_at: INICIO,
        ends_at: FIM,
        notify_client: false,
      });

      expect(prisma.agendaEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ notifyClient: false }),
        }),
      );

      await service.update(vendedor, EVENTO_ID, { notify_client: false });

      expect(prisma.agendaEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ notifyClient: false }),
        }),
      );
    });

    it('liga o aviso ao cliente por padrão e só o dono ou o Admin edita @spec:AC-395', async () => {
      await service.create(vendedor, {
        title: 'Reunião com Solar Villa',
        starts_at: INICIO,
        ends_at: FIM,
      });

      expect(prisma.agendaEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ notifyClient: true }),
        }),
      );

      const erro = await catchBusinessError(
        service.update(participante, EVENTO_ID, { notify_client: false }),
      );

      expect(erro.getStatus()).toBe(403);
      expect(prisma.agendaEvent.update).not.toHaveBeenCalled();
    });
  });

  describe('agenda pessoal e perfil Financeiro', () => {
    it('bloqueia Financeiro na agenda geral (list, create, update, complete, remove)', async () => {
      const erroList = await catchBusinessError(
        service.list(financeiro, { scope: 'GENERAL' }),
      );
      expect(erroList.getStatus()).toBe(403);
      expect(erroList.code).toBe('FORBIDDEN');

      const erroCreate = await catchBusinessError(
        service.create(financeiro, {
          title: 'Reunião geral',
          starts_at: INICIO,
          ends_at: FIM,
          scope: 'GENERAL',
        }),
      );
      expect(erroCreate.getStatus()).toBe(403);

      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({ ownerUserId: PARTICIPANT_ID, scope: 'GENERAL' }),
      );
      const erroUpdate = await catchBusinessError(
        service.update(financeiro, EVENTO_ID, { title: 'Editado' }),
      );
      expect(erroUpdate.getStatus()).toBe(403);

      const erroComplete = await catchBusinessError(
        service.complete(financeiro, EVENTO_ID),
      );
      expect(erroComplete.getStatus()).toBe(403);

      const erroRemove = await catchBusinessError(
        service.remove(financeiro, EVENTO_ID),
      );
      expect(erroRemove.getStatus()).toBe(403);
    });

    it('permite Financeiro gerenciar sua própria agenda pessoal sem vazar SSE para outros', async () => {
      prisma.agendaEvent.findMany.mockResolvedValue([
        evento({ ownerUserId: PARTICIPANT_ID, scope: 'PERSONAL' }),
      ]);

      const lista = await service.list(financeiro, { scope: 'PERSONAL' });
      expect(lista[0]?.scope).toBe('PERSONAL');
      expect(prisma.agendaEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tenantId: TENANT_ID,
            scope: 'PERSONAL',
            ownerUserId: PARTICIPANT_ID,
          }),
        }),
      );

      const criado = await service.create(financeiro, {
        title: 'Pagamento fornecedor',
        starts_at: INICIO,
        ends_at: FIM,
        scope: 'PERSONAL',
        participant_ids: [USER_ID],
      });
      expect(criado.scope).toBe('PERSONAL');
      expect(criado.participants.map((p) => p.id)).toEqual([PARTICIPANT_ID]);
      expect(realtime.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: TENANT_ID,
          userId: PARTICIPANT_ID,
          type: 'agenda.changed',
        }),
      );

      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({ ownerUserId: PARTICIPANT_ID, scope: 'PERSONAL' }),
      );
      await service.update(financeiro, EVENTO_ID, { title: 'Atualizado' });
      await service.complete(financeiro, EVENTO_ID);
      await service.remove(financeiro, EVENTO_ID);
    });

    it('impede usuário comum de visualizar agenda pessoal de outro usuário', async () => {
      const erro = await catchBusinessError(
        service.list(vendedor, {
          scope: 'PERSONAL',
          owner_user_id: PARTICIPANT_ID,
        }),
      );
      expect(erro.getStatus()).toBe(403);
      expect(erro.code).toBe('FORBIDDEN');
    });

    it('Admin lista a própria agenda pessoal por padrão e visualiza a de outros sem poder editar/excluir', async () => {
      await service.list(administrador, { scope: 'PERSONAL' });
      expect(prisma.agendaEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            scope: 'PERSONAL',
            ownerUserId: OUTRO_USUARIO_ID,
          }),
        }),
      );

      prisma.user.findFirst.mockResolvedValueOnce({ id: PARTICIPANT_ID });
      await service.list(administrador, {
        scope: 'PERSONAL',
        owner_user_id: PARTICIPANT_ID,
      });
      expect(prisma.agendaEvent.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            scope: 'PERSONAL',
            ownerUserId: PARTICIPANT_ID,
          }),
        }),
      );

      // Admin não pode editar, concluir, reabrir, apagar ou restaurar evento pessoal de outro usuário.
      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({ ownerUserId: USER_ID, scope: 'PERSONAL' }),
      );
      for (const acao of [
        service.update(administrador, EVENTO_ID, { title: 'Invasão' }),
        service.complete(administrador, EVENTO_ID),
        service.reopen(administrador, EVENTO_ID),
        service.remove(administrador, EVENTO_ID),
        service.restore(administrador, EVENTO_ID),
      ]) {
        const erro = await catchBusinessError(acao);
        expect(erro.getStatus()).toBe(403);
        expect(erro.code).toBe('FORBIDDEN');
      }
      expect(prisma.agendaEvent.update).not.toHaveBeenCalled();
    });
  });

  describe('tipo do agendamento', () => {
    it('grava o kind na criação, usa EVENTO como padrão e permite editar @spec:AC-495', async () => {
      const criado = await service.create(vendedor, {
        title: 'Ligar para cliente',
        starts_at: INICIO,
        ends_at: FIM,
        kind: 'CONTATO',
      });

      expect(prisma.agendaEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ kind: 'CONTATO' }),
        }),
      );
      expect(criado.kind).toBe('CONTATO');

      await service.create(vendedor, {
        title: 'Reunião comum',
        starts_at: INICIO,
        ends_at: FIM,
      });
      const chamadaPadrao = prisma.agendaEvent.create.mock.calls[1][0] as {
        data: Record<string, unknown>;
      };
      expect(chamadaPadrao.data.kind).toBe('EVENTO');

      prisma.agendaEvent.update.mockResolvedValueOnce(
        evento({ kind: 'SUPORTE' }),
      );
      const editado = await service.update(vendedor, EVENTO_ID, {
        kind: 'SUPORTE',
      });
      expect(prisma.agendaEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ kind: 'SUPORTE' }),
        }),
      );
      expect(editado.kind).toBe('SUPORTE');
    });

    it('lista e detalha o kind e o intervalo de lembrete @spec:AC-508', async () => {
      prisma.agendaEvent.findMany.mockResolvedValueOnce([
        evento({ kind: 'LEMBRETE', reminderIntervalMinutes: 15 }),
      ]);

      const lista = await service.list(vendedor, {
        from: '2026-11-24T00:00:00.000Z',
        to: '2026-11-29T00:00:00.000Z',
      });

      expect(lista[0]).toMatchObject({
        kind: 'LEMBRETE',
        reminder_interval_minutes: 15,
      });

      prisma.agendaEvent.update.mockResolvedValueOnce(
        evento({ kind: 'CONTATO', reminderIntervalMinutes: 30 }),
      );
      const resposta = await service.update(vendedor, EVENTO_ID, {
        kind: 'CONTATO',
      });

      expect(resposta).toMatchObject({
        kind: 'CONTATO',
        reminder_interval_minutes: 30,
      });
    });

    it('evento legado sem kind na resposta cai em EVENTO @spec:AC-500', async () => {
      prisma.agendaEvent.findMany.mockResolvedValueOnce([evento()]);

      const lista = await service.list(vendedor, {
        from: '2026-11-24T00:00:00.000Z',
        to: '2026-11-29T00:00:00.000Z',
      });

      expect(lista[0].kind).toBe('EVENTO');
      expect(lista[0].reminder_interval_minutes).toBeNull();
    });
  });

  describe('lembrete repetitivo até concluir', () => {
    const INICIO_FUTURO = '2099-11-28T17:00:00.000Z';
    const FIM_FUTURO = '2099-11-28T18:00:00.000Z';

    it('cria com intervalo e agenda o primeiro disparo em startsAt @spec:AC-502', async () => {
      const criado = await service.create(vendedor, {
        title: 'Ligar para cliente',
        starts_at: INICIO_FUTURO,
        ends_at: FIM_FUTURO,
        reminder_interval_minutes: 10,
      });

      expect(prisma.agendaEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            reminderIntervalMinutes: 10,
            nextReminderAt: new Date(INICIO_FUTURO),
          }),
        }),
      );
      expect(criado.reminder_interval_minutes).toBe(10);

      await service.create(vendedor, {
        title: 'Sem lembrete',
        starts_at: INICIO_FUTURO,
        ends_at: FIM_FUTURO,
      });
      const semIntervalo = prisma.agendaEvent.create.mock.calls[1][0] as {
        data: Record<string, unknown>;
      };
      expect(semIntervalo.data.reminderIntervalMinutes).toBeNull();
      expect(semIntervalo.data.nextReminderAt).toBeNull();
    });

    it('ao mudar horário ou intervalo recalcula o próximo disparo @spec:AC-503', async () => {
      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({
          reminderIntervalMinutes: 10,
          nextReminderAt: new Date(INICIO),
          startsAt: new Date(INICIO_FUTURO),
          endsAt: new Date(FIM_FUTURO),
        }),
      );

      await service.update(vendedor, EVENTO_ID, {
        starts_at: '2099-12-01T17:00:00.000Z',
        ends_at: '2099-12-01T18:00:00.000Z',
      });

      expect(prisma.agendaEvent.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            nextReminderAt: new Date('2099-12-01T17:00:00.000Z'),
          }),
        }),
      );

      await service.update(vendedor, EVENTO_ID, {
        reminder_interval_minutes: 30,
      });
      const chamadaIntervalo = prisma.agendaEvent.update.mock.calls.at(
        -1,
      )?.[0] as { data: Record<string, unknown> };
      expect(chamadaIntervalo.data.reminderIntervalMinutes).toBe(30);
      expect(chamadaIntervalo.data.nextReminderAt).toEqual(
        new Date(INICIO_FUTURO),
      );
    });

    it('desligar o lembrete repetitivo limpa o próximo disparo @spec:AC-503', async () => {
      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({
          reminderIntervalMinutes: 10,
          nextReminderAt: new Date(INICIO_FUTURO),
          startsAt: new Date(INICIO_FUTURO),
          endsAt: new Date(FIM_FUTURO),
        }),
      );

      await service.update(vendedor, EVENTO_ID, {
        reminder_interval_minutes: null,
      });

      expect(prisma.agendaEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            reminderIntervalMinutes: null,
            nextReminderAt: null,
          }),
        }),
      );
    });

    it('concluir limpa o próximo disparo e reabrir reagenda @spec:AC-504', async () => {
      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({
          reminderIntervalMinutes: 15,
          nextReminderAt: new Date(INICIO),
          startsAt: new Date(INICIO_FUTURO),
          endsAt: new Date(FIM_FUTURO),
        }),
      );

      await service.complete(vendedor, EVENTO_ID);

      expect(prisma.agendaEvent.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ nextReminderAt: null }),
        }),
      );

      await service.reopen(vendedor, EVENTO_ID);

      expect(prisma.agendaEvent.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            completedAt: null,
            nextReminderAt: new Date(INICIO_FUTURO),
          }),
        }),
      );
    });

    it('reabrir evento já iniciado reagenda para agora @spec:AC-504', async () => {
      const inicioPassado = new Date('2020-01-01T12:00:00.000Z');
      prisma.agendaEvent.findFirst.mockResolvedValue(
        evento({
          reminderIntervalMinutes: 5,
          nextReminderAt: null,
          startsAt: inicioPassado,
        }),
      );

      const antes = Date.now();
      await service.reopen(vendedor, EVENTO_ID);
      const chamada = prisma.agendaEvent.update.mock.calls.at(-1)?.[0] as {
        data: { nextReminderAt: Date };
      };

      expect(chamada.data.nextReminderAt).toBeInstanceOf(Date);
      expect(chamada.data.nextReminderAt.getTime()).toBeGreaterThanOrEqual(
        antes,
      );
      expect(chamada.data.nextReminderAt.getTime()).toBeLessThanOrEqual(
        Date.now(),
      );
    });
  });
});
