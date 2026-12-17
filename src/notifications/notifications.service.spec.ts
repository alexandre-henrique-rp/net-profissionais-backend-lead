import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { PushService } from '../push/push.service.js';
import type { RealtimeEventsService } from '../realtime/realtime-events.service.js';
import { NotificationsService } from './notifications.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const OUTRO_USUARIO_ID = '33333333-3333-4333-8333-333333333333';
const NOTIFICACAO_ID = '44444444-4444-4444-8444-444444444444';
const TAREFA_ID = '55555555-5555-4555-8555-555555555555';
const LEAD_ID = '66666666-6666-4666-8666-666666666666';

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

/** Notificação do banco como o serviço resolve. */
function notificacao(overrides: Record<string, unknown> = {}) {
  return {
    id: NOTIFICACAO_ID,
    tenantId: TENANT_ID,
    userId: USER_ID,
    type: 'AGENDA_REMINDER',
    title: 'Reunião em 30 minutos',
    body: 'Reunião com Solar Villa · 14:00',
    link: '/agenda',
    readAt: null,
    createdAt: new Date('2026-11-28T12:00:00.000Z'),
    ...overrides,
  };
}

/** Tarefa de lead do banco. */
function tarefa(overrides: Record<string, unknown> = {}) {
  return {
    id: TAREFA_ID,
    tenantId: TENANT_ID,
    tenantLeadId: LEAD_ID,
    userId: USER_ID,
    title: 'Enviar proposta',
    dueAt: new Date('2026-11-27T21:00:00.000Z'),
    doneAt: null,
    notifiedAt: null,
    createdAt: new Date('2026-11-26T12:00:00.000Z'),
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

describe('NotificationsService', () => {
  let prisma: {
    notification: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    leadTask: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    tenantLead: { findFirst: ReturnType<typeof vi.fn> };
    user: { findMany: ReturnType<typeof vi.fn> };
  };
  let realtime: { emit: ReturnType<typeof vi.fn> };
  let push: { dispatch: ReturnType<typeof vi.fn> };
  let service: NotificationsService;

  beforeEach(() => {
    prisma = {
      notification: {
        findMany: vi.fn().mockResolvedValue([notificacao()]),
        findFirst: vi.fn().mockResolvedValue(notificacao()),
        count: vi.fn().mockResolvedValue(3),
        create: vi
          .fn()
          .mockImplementation(
            async ({ data }: { data: Record<string, unknown> }) =>
              notificacao(data),
          ),
        update: vi
          .fn()
          .mockImplementation(
            async ({ data }: { data: Record<string, unknown> }) =>
              notificacao(data),
          ),
        updateMany: vi.fn().mockResolvedValue({ count: 3 }),
      },
      leadTask: {
        findMany: vi.fn().mockResolvedValue([tarefa()]),
        findFirst: vi.fn().mockResolvedValue(tarefa()),
        create: vi
          .fn()
          .mockImplementation(
            async ({ data }: { data: Record<string, unknown> }) => tarefa(data),
          ),
        update: vi
          .fn()
          .mockImplementation(
            async ({ data }: { data: Record<string, unknown> }) => tarefa(data),
          ),
      },
      tenantLead: { findFirst: vi.fn().mockResolvedValue({ id: LEAD_ID }) },
      user: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ id: USER_ID }, { id: OUTRO_USUARIO_ID }]),
      },
    };

    realtime = { emit: vi.fn() };
    push = { dispatch: vi.fn().mockResolvedValue([]) };
    service = new NotificationsService(
      prisma as unknown as PrismaService,
      realtime as unknown as RealtimeEventsService,
      push as unknown as PushService,
    );
  });

  describe('central de notificações', () => {
    it('lista só as notificações da pessoa @spec:AC-272', async () => {
      const lista = await service.list(vendedor);

      expect(prisma.notification.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tenantId: TENANT_ID,
            userId: USER_ID,
          }),
        }),
      );
      expect(lista.items).toHaveLength(1);
      expect(lista.unread_count).toBe(3);
    });

    it('conta as não lidas para o badge do sino @spec:AC-288', async () => {
      const contador = await service.unreadCount(vendedor);

      expect(prisma.notification.count).toHaveBeenCalledWith({
        where: {
          tenantId: TENANT_ID,
          userId: USER_ID,
          readAt: null,
        },
      });
      expect(contador).toBe(3);
    });

    it('marca uma notificação como lida @spec:AC-272', async () => {
      await service.markRead(vendedor, NOTIFICACAO_ID);

      expect(prisma.notification.update).toHaveBeenCalledWith({
        where: { id: NOTIFICACAO_ID },
        data: { readAt: expect.any(Date) },
      });
    });

    it('recusa marcar como lida a notificação de outra pessoa @spec:AC-272', async () => {
      prisma.notification.findFirst.mockResolvedValue(null);

      const erro = await catchBusinessError(
        service.markRead(vendedor, NOTIFICACAO_ID),
      );

      expect(erro.getStatus()).toBe(404);
      expect(prisma.notification.update).not.toHaveBeenCalled();
    });

    it('marca todas como lidas @spec:AC-272', async () => {
      const resultado = await service.markAllRead(vendedor);

      expect(prisma.notification.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ readAt: null }),
        }),
      );
      expect(resultado.updated).toBe(3);
    });

    it('publica a notificação no tempo real ao criá-la @spec:AC-273', async () => {
      await service.create({
        tenantId: TENANT_ID,
        userId: USER_ID,
        type: 'AGENDA_REMINDER',
        title: 'Reunião em 30 minutos',
      });

      expect(realtime.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: TENANT_ID,
          userId: USER_ID,
          type: 'notification',
        }),
      );
    });

    it('dispara o aviso no aparelho ao criar a notificação @spec:AC-328', async () => {
      await service.create({
        tenantId: TENANT_ID,
        userId: USER_ID,
        type: 'AGENDA_REMINDER',
        title: 'Reunião em 30 minutos',
        body: 'Solar Villa · 14:00',
        link: '/agenda',
      });

      expect(push.dispatch).toHaveBeenCalledWith({
        tenantId: TENANT_ID,
        userId: USER_ID,
        title: 'Reunião em 30 minutos',
        body: 'Solar Villa · 14:00',
        link: '/agenda',
        notificationId: NOTIFICACAO_ID,
      });
    });
  });

  describe('comunicado do Administrador', () => {
    it('avisa cada pessoa ativa da corporação @spec:AC-336', async () => {
      const resultado = await service.broadcast(administrador, {
        title: 'Mudança no horário',
        body: 'A partir de segunda o suporte atende das 9h às 18h.',
      });

      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: { tenantId: TENANT_ID, status: 'ACTIVE' },
        select: { id: true },
      });
      expect(resultado.created).toBe(2);
      // Uma notificação — e um aviso no aparelho — por pessoa.
      expect(prisma.notification.create).toHaveBeenCalledTimes(2);
      expect(push.dispatch).toHaveBeenCalledTimes(2);
    });

    it('recusa o comunicado de quem não é Administrador @spec:AC-337', async () => {
      const erro = await catchBusinessError(
        service.broadcast(vendedor, { title: 'Mudança', body: 'Novo horário' }),
      );

      expect(erro.getStatus()).toBe(403);
      expect(prisma.notification.create).not.toHaveBeenCalled();
    });
  });

  describe('alertas de lead', () => {
    it('cria o alerta privado de quem o criou @spec:AC-271', async () => {
      const criada = await service.createTask(vendedor, LEAD_ID, {
        title: 'Enviar proposta',
        due_at: '2026-11-27T21:00:00.000Z',
      });

      expect(prisma.leadTask.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            tenantId: TENANT_ID,
            tenantLeadId: LEAD_ID,
            userId: USER_ID,
            title: 'Enviar proposta',
          }),
        }),
      );
      expect(criada.tenant_lead_id).toBe(LEAD_ID);
    });

    it('recusa lead de outra corporação @spec:AC-271', async () => {
      prisma.tenantLead.findFirst.mockResolvedValue(null);

      const erro = await catchBusinessError(
        service.createTask(vendedor, LEAD_ID, {
          title: 'Enviar proposta',
          due_at: '2026-11-27T21:00:00.000Z',
        }),
      );

      expect(erro.getStatus()).toBe(404);
      expect(prisma.leadTask.create).not.toHaveBeenCalled();
    });

    it('esconde o alerta de outra pessoa @spec:AC-271', async () => {
      await service.listTasks(vendedor, LEAD_ID);

      expect(prisma.leadTask.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ userId: USER_ID }),
        }),
      );
    });

    it('deixa o Administrador ver o alerta de outra pessoa @spec:AC-271', async () => {
      await service.listTasks(administrador, LEAD_ID);

      const chamada = prisma.leadTask.findMany.mock.calls[0][0] as {
        where: Record<string, unknown>;
      };

      expect(chamada.where).not.toHaveProperty('userId');
    });

    it('recusa concluir o alerta de outra pessoa @spec:AC-271', async () => {
      prisma.leadTask.findFirst.mockResolvedValue(
        tarefa({ userId: OUTRO_USUARIO_ID }),
      );

      const erro = await catchBusinessError(
        service.completeTask(vendedor, LEAD_ID, TAREFA_ID, true),
      );

      expect(erro.getStatus()).toBe(403);
      expect(prisma.leadTask.update).not.toHaveBeenCalled();
    });

    it('o Financeiro só lista, cria e conclui alertas de negócio ganho @spec:AC-475', async () => {
      const financeiro: AuthUser = {
        ...vendedor,
        sessionId: 'sess-financeiro',
        operationalRole: 'FINANCEIRO',
      };
      const ondeGanho = {
        id: LEAD_ID,
        tenantId: TENANT_ID,
        wonAt: { not: null },
        status: { not: 'LOST' },
        stage: {
          isLostStage: false,
          OR: [
            { ownerId: null, code: '6_fechado_ganho' },
            { ownerId: { not: null }, canonicalCode: '6_fechado_ganho' },
          ],
        },
      };

      // Lead fora de ganho: as três operações respondem 404.
      prisma.tenantLead.findFirst.mockResolvedValue(null);
      for (const operacao of [
        () => service.listTasks(financeiro, LEAD_ID),
        () =>
          service.createTask(financeiro, LEAD_ID, {
            title: 'Cobrar NF',
            due_at: '2026-11-30T12:00:00.000Z',
          }),
        () => service.completeTask(financeiro, LEAD_ID, TAREFA_ID),
      ]) {
        const erro = await operacao().then(
          () => null,
          (thrown: unknown) => thrown,
        );
        expect(erro).toBeInstanceOf(BusinessException);
        expect((erro as BusinessException).getStatus()).toBe(404);
        expect((erro as BusinessException).code).toBe('LEAD_NOT_FOUND');
      }
      expect(prisma.leadTask.findMany).not.toHaveBeenCalled();
      expect(prisma.leadTask.create).not.toHaveBeenCalled();
      expect(prisma.leadTask.update).not.toHaveBeenCalled();
      for (const [args] of prisma.tenantLead.findFirst.mock.calls) {
        expect(args).toEqual({ where: ondeGanho, select: { id: true } });
      }

      // Negócio ganho: as três operações funcionam.
      prisma.tenantLead.findFirst.mockResolvedValue({ id: LEAD_ID });
      await service.listTasks(financeiro, LEAD_ID);
      await service.createTask(financeiro, LEAD_ID, {
        title: 'Cobrar NF',
        due_at: '2026-11-30T12:00:00.000Z',
      });
      await service.completeTask(financeiro, LEAD_ID, TAREFA_ID);
      expect(prisma.leadTask.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.leadTask.create).toHaveBeenCalledTimes(1);
      expect(prisma.leadTask.update).toHaveBeenCalledTimes(1);

      // Os outros papéis seguem com o `where` de antes.
      prisma.tenantLead.findFirst.mockClear();
      await service.createTask(vendedor, LEAD_ID, {
        title: 'Enviar proposta',
        due_at: '2026-11-30T12:00:00.000Z',
      });
      expect(prisma.tenantLead.findFirst).toHaveBeenCalledWith({
        where: { id: LEAD_ID, tenantId: TENANT_ID },
        select: { id: true },
      });
    });

    it('conclui o próprio alerta @spec:AC-271', async () => {
      const concluida = await service.completeTask(
        vendedor,
        LEAD_ID,
        TAREFA_ID,
        true,
      );

      expect(prisma.leadTask.update).toHaveBeenCalledWith({
        where: { id: TAREFA_ID },
        data: { doneAt: expect.any(Date) },
      });
      expect(concluida.done_at).toBeInstanceOf(Date);
    });
  });
});
