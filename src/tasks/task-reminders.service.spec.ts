import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { MailService } from '../mail/mail.service.js';
import {
  NOTIFICATION_TYPES,
  type NotificationsService,
} from '../notifications/notifications.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { TaskPagesService } from './task-pages.service.js';
import { TaskRemindersService } from './task-reminders.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const PAGE_ID = '33333333-3333-4333-8333-333333333333';
const TAREFA_ID = '44444444-4444-4444-8444-444444444444';
const LEMBRETE_ID = '55555555-5555-4555-8555-555555555555';
const OUTRO_LEMBRETE_ID = '66666666-6666-4666-8666-666666666666';
const OUTRO_USUARIO_ID = '77777777-7777-4777-8777-777777777777';

const membro: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-membro',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

/** Instante de referência da varredura — 13:30 UTC. */
const AGORA = new Date('2026-12-15T13:30:00.000Z');

/** Lembrete das 13:00 UTC (já chegou na hora). */
const INICIO = new Date('2026-12-15T13:00:00.000Z');

/** Lembrete do banco como o serviço resolve. */
function lembrete(overrides: Record<string, unknown> = {}) {
  return {
    id: LEMBRETE_ID,
    tenantId: TENANT_ID,
    taskId: TAREFA_ID,
    userId: USER_ID,
    remindAt: INICIO,
    sentAt: null,
    user: { name: 'Ana Vendedora', email: 'ana@tenant.test' },
    task: {
      id: TAREFA_ID,
      pageId: PAGE_ID,
      title: 'Enviar proposta',
      completedAt: null,
    },
    ...overrides,
  };
}

/** Extrai o erro de negócio lançado (ou falha se nada foi lançado). */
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

describe('TaskRemindersService', () => {
  /** Lembretes que o banco "devolve". */
  let lembretes: ReturnType<typeof lembrete>[];
  let prisma: {
    task: { findFirst: ReturnType<typeof vi.fn> };
    taskReminder: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
  };
  let pages: { assertCanReadPage: ReturnType<typeof vi.fn> };
  let notifications: { create: ReturnType<typeof vi.fn> };
  let mail: { sendTaskReminder: ReturnType<typeof vi.fn> };
  let service: TaskRemindersService;

  beforeEach(() => {
    lembretes = [];

    prisma = {
      task: {
        findFirst: vi.fn(async () => ({ id: TAREFA_ID, pageId: PAGE_ID })),
      },
      taskReminder: {
        // A varredura filtra por horário e por `sentAt`; a listagem filtra por
        // tarefa e pessoa — o mock respeita os dois contratos.
        findMany: vi.fn(
          async ({ where }: { where: Record<string, unknown> }) => {
            if (where.taskId) {
              return lembretes.filter(
                (candidato) =>
                  candidato.taskId === where.taskId &&
                  candidato.userId === where.userId,
              );
            }

            const limite = (where.remindAt as { lte: Date }).lte;

            return lembretes.filter(
              (candidato) =>
                candidato.remindAt <= limite && candidato.sentAt === null,
            );
          },
        ),
        findFirst: vi.fn(
          async ({ where }: { where: { id: string; userId: string } }) =>
            lembretes.find(
              (candidato) =>
                candidato.id === where.id && candidato.userId === where.userId,
            ) ?? null,
        ),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const criado = lembrete({
            id: 'novo-lembrete',
            remindAt: data.remindAt as Date,
          });
          lembretes.push(criado);

          return criado;
        }),
        // Grava de verdade: a dedup precisa valer entre duas varreduras.
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => {
            const alvo = lembretes.find(
              (candidato) => candidato.id === where.id,
            );

            if (alvo) {
              Object.assign(alvo, data);
            }

            return alvo ?? {};
          },
        ),
        delete: vi.fn(async ({ where }: { where: { id: string } }) => {
          const indice = lembretes.findIndex(
            (candidato) => candidato.id === where.id,
          );

          if (indice >= 0) {
            lembretes.splice(indice, 1);
          }

          return {};
        }),
      },
    };

    pages = {
      assertCanReadPage: vi.fn(async () => ({
        id: PAGE_ID,
        name: 'Implantação',
        description: null,
      })),
    };
    notifications = { create: vi.fn().mockResolvedValue({}) };
    mail = { sendTaskReminder: vi.fn().mockResolvedValue(undefined) };

    service = new TaskRemindersService(
      prisma as unknown as PrismaService,
      pages as unknown as TaskPagesService,
      notifications as unknown as NotificationsService,
      mail as unknown as MailService,
    );
  });

  describe('varredura', () => {
    it('sem lembrete ninguém é avisado @spec:AC-404', async () => {
      const resultado = await service.scan(AGORA);

      expect(resultado.lembretes).toBe(0);
      expect(notifications.create).not.toHaveBeenCalled();
      expect(mail.sendTaskReminder).not.toHaveBeenCalled();
    });

    it('avisa só quem criou o lembrete @spec:AC-404', async () => {
      lembretes.push(lembrete());

      const resultado = await service.scan(AGORA);

      expect(resultado.lembretes).toBe(1);
      expect(notifications.create).toHaveBeenCalledTimes(1);
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: USER_ID,
          tenantId: TENANT_ID,
          type: NOTIFICATION_TYPES.taskReminder,
          title: 'Lembrete de tarefa',
          link: `/tarefas/${PAGE_ID}?task=${TAREFA_ID}`,
        }),
      );
    });

    it('procura só o que chegou na hora, ainda não foi enviado e não está excluído @spec:AC-405', async () => {
      await service.scan(AGORA);

      expect(prisma.taskReminder.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            remindAt: { lte: AGORA },
            sentAt: null,
            task: { deletedAt: null, page: { deletedAt: null } },
          },
        }),
      );
    });

    it('dispara uma única vez @spec:AC-405', async () => {
      lembretes.push(lembrete());

      const primeira = await service.scan(AGORA);
      const segunda = await service.scan(AGORA);

      expect(primeira.lembretes).toBe(1);
      expect(segunda.lembretes).toBe(0);
      expect(notifications.create).toHaveBeenCalledTimes(1);
      expect(prisma.taskReminder.update).toHaveBeenCalledWith({
        where: { id: LEMBRETE_ID },
        data: { sentAt: AGORA },
      });
    });

    it('envia e-mail junto do aviso e isola a falha de SMTP @spec:AC-407', async () => {
      mail.sendTaskReminder.mockRejectedValue(new Error('SMTP fora do ar'));
      lembretes.push(lembrete());

      const resultado = await service.scan(AGORA);

      expect(resultado.lembretes).toBe(1);
      expect(notifications.create).toHaveBeenCalledTimes(1);
      expect(mail.sendTaskReminder).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'ana@tenant.test',
          name: 'Ana Vendedora',
          taskTitle: 'Enviar proposta',
          link: `/tarefas/${PAGE_ID}?task=${TAREFA_ID}`,
        }),
      );
      // A falha do e-mail não impede a dedup.
      expect(prisma.taskReminder.update).toHaveBeenCalledWith({
        where: { id: LEMBRETE_ID },
        data: { sentAt: AGORA },
      });
    });

    it('tarefa concluída não avisa e o lembrete fica pendente @spec:AC-408', async () => {
      lembretes.push(
        lembrete({
          task: {
            id: TAREFA_ID,
            pageId: PAGE_ID,
            title: 'Enviar proposta',
            completedAt: new Date('2026-12-14T10:00:00.000Z'),
          },
        }),
      );

      const resultado = await service.scan(AGORA);

      expect(resultado.lembretes).toBe(0);
      expect(notifications.create).not.toHaveBeenCalled();
      expect(prisma.taskReminder.update).not.toHaveBeenCalled();
    });
  });

  describe('API', () => {
    it('lista só os meus lembretes @spec:AC-404', async () => {
      lembretes.push(
        lembrete(),
        lembrete({ id: OUTRO_LEMBRETE_ID, userId: OUTRO_USUARIO_ID }),
      );

      const lista = await service.list(membro, TAREFA_ID);

      expect(lista).toHaveLength(1);
      expect(lista[0]).toEqual({
        id: LEMBRETE_ID,
        task_id: TAREFA_ID,
        remind_at: INICIO,
        sent_at: null,
      });
    });

    it('cria o lembrete no futuro e devolve a minha lista @spec:AC-406', async () => {
      const futuro = new Date(Date.now() + 3_600_000).toISOString();

      const lista = await service.create(membro, TAREFA_ID, {
        remind_at: futuro,
      });

      expect(prisma.taskReminder.create).toHaveBeenCalledWith({
        data: {
          tenantId: TENANT_ID,
          taskId: TAREFA_ID,
          userId: USER_ID,
          remindAt: new Date(futuro),
        },
      });
      expect(lista).toHaveLength(1);
    });

    it('recusa lembrete no passado @spec:AC-406', async () => {
      const erro = await catchBusinessError(
        service.create(membro, TAREFA_ID, {
          remind_at: '2020-01-01T10:00:00.000Z',
        }),
      );

      expect(erro.getStatus()).toBe(400);
      expect(erro.code).toBe('VALIDATION_ERROR');
      expect(prisma.taskReminder.create).not.toHaveBeenCalled();
    });

    it('cancela o meu lembrete e ele deixa de disparar @spec:AC-406', async () => {
      lembretes.push(lembrete());

      const resultado = await service.remove(membro, TAREFA_ID, LEMBRETE_ID);

      expect(resultado).toEqual({ deleted: true, id: LEMBRETE_ID });
      expect(prisma.taskReminder.delete).toHaveBeenCalledWith({
        where: { id: LEMBRETE_ID },
      });

      const varredura = await service.scan(AGORA);

      expect(varredura.lembretes).toBe(0);
      expect(notifications.create).not.toHaveBeenCalled();
    });

    it('o lembrete de outra pessoa não existe para mim @spec:AC-406', async () => {
      lembretes.push(
        lembrete({ id: OUTRO_LEMBRETE_ID, userId: OUTRO_USUARIO_ID }),
      );

      const erro = await catchBusinessError(
        service.remove(membro, TAREFA_ID, OUTRO_LEMBRETE_ID),
      );

      expect(erro.getStatus()).toBe(404);
      expect(erro.code).toBe('TASK_REMINDER_NOT_FOUND');
      expect(prisma.taskReminder.delete).not.toHaveBeenCalled();
    });

    it('recusa quem não é membro da página @spec:AC-406', async () => {
      pages.assertCanReadPage.mockRejectedValue(
        new BusinessException(403, 'FORBIDDEN', 'Sem acesso.'),
      );

      const erro = await catchBusinessError(service.list(membro, TAREFA_ID));

      expect(erro.getStatus()).toBe(403);
    });
  });
});
