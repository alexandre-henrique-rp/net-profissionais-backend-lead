import type { MailService } from '../mail/mail.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  NOTIFICATION_TYPES,
  type NotificationsService,
} from '../notifications/notifications.service.js';
import { AgendaRemindersService } from './agenda-reminders.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const DONO_ID = '22222222-2222-4222-8222-222222222222';
const EVENTO_ID = '44444444-4444-4444-8444-444444444444';
const TAREFA_ID = '55555555-5555-4555-8555-555555555555';
const LEAD_ID = '66666666-6666-4666-8666-666666666666';
const ADMIN_ID = '77777777-7777-4777-8777-777777777777';
const PARTICIPANT_ID = '88888888-8888-4888-8888-888888888888';

/** Instante de referência dos testes — 13:30 UTC. */
const AGORA = new Date('2026-11-28T13:30:00.000Z');

/** Evento das 14:00 UTC (30 minutos de distância). */
const INICIO_30 = new Date('2026-11-28T14:00:00.000Z');

/** Evento das 13:34 UTC (4 minutos de distância). */
const INICIO_5 = new Date('2026-11-28T13:34:00.000Z');

/** Pessoas do tenant como a consulta do lembrete devolve. */
const PESSOAS: Record<string, { id: string; name: string; email: string }> = {
  [DONO_ID]: { id: DONO_ID, name: 'Ana Dono', email: 'ana@tenant.test' },
  [ADMIN_ID]: { id: ADMIN_ID, name: 'Bruno Admin', email: 'bruno@tenant.test' },
  [PARTICIPANT_ID]: {
    id: PARTICIPANT_ID,
    name: 'Carla Participante',
    email: 'carla@tenant.test',
  },
};

/** Pessoa do tenant pelo identificador. */
function pessoa(userId: string) {
  return PESSOAS[userId];
}

/** Evento do banco como o serviço resolve. */
function evento(overrides: Record<string, unknown> = {}) {
  return {
    id: EVENTO_ID,
    tenantId: TENANT_ID,
    ownerUserId: DONO_ID,
    owner: pessoa(DONO_ID),
    tenantLeadId: null,
    tenantLead: null,
    title: 'Reunião com Solar Villa',
    description: null,
    location: null,
    startsAt: INICIO_30,
    endsAt: new Date('2026-11-28T15:00:00.000Z'),
    reminded30StartsAt: null,
    reminded5StartsAt: null,
    notifyClient: true,
    notificationSettings: [],
    participants: [],
    createdAt: new Date('2026-11-20T12:00:00.000Z'),
    updatedAt: new Date('2026-11-20T12:00:00.000Z'),
    ...overrides,
  };
}

/** Tarefa de lead vencida. */
function tarefa(overrides: Record<string, unknown> = {}) {
  return {
    id: TAREFA_ID,
    tenantId: TENANT_ID,
    tenantLeadId: LEAD_ID,
    userId: DONO_ID,
    title: 'Enviar proposta',
    dueAt: new Date('2026-11-27T21:00:00.000Z'),
    doneAt: null,
    notifiedAt: null,
    createdAt: new Date('2026-11-26T12:00:00.000Z'),
    tenantLead: {
      lead: { companyName: 'Solar Villa Comércio', tradeName: null },
    },
    ...overrides,
  };
}

describe('AgendaRemindersService', () => {
  /** Eventos que o banco "devolve" — o mock respeita a janela da consulta. */
  let eventos: ReturnType<typeof evento>[];
  /** Tarefas que o banco "devolve". */
  let tarefas: ReturnType<typeof tarefa>[];
  let prisma: {
    agendaEvent: {
      findMany: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    leadTask: {
      findMany: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
  };
  let notifications: { create: ReturnType<typeof vi.fn> };
  let mail: { sendAgendaReminder: ReturnType<typeof vi.fn> };
  let service: AgendaRemindersService;

  beforeEach(() => {
    eventos = [];
    tarefas = [];

    prisma = {
      agendaEvent: {
        // O banco filtra pela janela `(agora, agora + minutos]` — o mock
        // precisa respeitar o filtro, senão os dois varrimentos (30 e 5
        // minutos) enxergariam o mesmo evento.
        findMany: vi
          .fn()
          .mockImplementation(
            async ({
              where,
            }: {
              where: { startsAt: { gt: Date; lte: Date } };
            }) =>
              eventos.filter(
                (candidato) =>
                  candidato.startsAt > where.startsAt.gt &&
                  candidato.startsAt <= where.startsAt.lte,
              ),
          ),
        // Grava de verdade no evento guardado: a dedup precisa valer entre
        // duas varreduras do mesmo teste.
        update: vi
          .fn()
          .mockImplementation(
            async ({
              where,
              data,
            }: {
              where: { id: string };
              data: Record<string, unknown>;
            }) => {
              const alvo = eventos.find(
                (candidato) => candidato.id === where.id,
              );

              if (alvo) {
                Object.assign(alvo, data);
              }

              return alvo ?? {};
            },
          ),
      },
      leadTask: {
        findMany: vi
          .fn()
          .mockImplementation(
            async ({ where }: { where: { dueAt: { lte: Date } } }) =>
              tarefas.filter(
                (candidato) =>
                  candidato.dueAt <= where.dueAt.lte &&
                  candidato.doneAt === null &&
                  candidato.notifiedAt === null,
              ),
          ),
        update: vi.fn().mockResolvedValue({}),
      },
    };

    notifications = { create: vi.fn().mockResolvedValue({}) };
    mail = { sendAgendaReminder: vi.fn().mockResolvedValue(undefined) };
    service = new AgendaRemindersService(
      prisma as unknown as PrismaService,
      notifications as unknown as NotificationsService,
      mail as unknown as MailService,
    );
  });

  it('avisa 30 minutos antes da reunião @spec:AC-269', async () => {
    eventos.push(evento());

    const resultado = await service.scan(AGORA);

    expect(resultado.lembretes).toBe(1);
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: DONO_ID,
        type: NOTIFICATION_TYPES.agendaReminder,
        title: 'Reunião em 30 minutos',
      }),
    );
  });

  it('avisa 5 minutos antes da reunião @spec:AC-269', async () => {
    eventos.push(evento({ startsAt: INICIO_5 }));

    await service.scan(AGORA);

    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Reunião em 5 minutos' }),
    );
  });

  it('não repete o lembrete do mesmo horário @spec:AC-269', async () => {
    // O evento já foi avisado para este mesmo horário.
    eventos.push(evento({ reminded30StartsAt: INICIO_30 }));

    const resultado = await service.scan(AGORA);

    expect(resultado.lembretes).toBe(0);
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('avisa de novo quando a reunião é adiada @spec:AC-269', async () => {
    // A reunião era às 14:00 (já avisada) e foi adiada para 13:55: o
    // lembrete de 30 minutos precisa tocar de novo para o novo horário.
    const novoInicio = new Date('2026-11-28T13:55:00.000Z');

    eventos.push(
      evento({
        startsAt: novoInicio,
        reminded30StartsAt: INICIO_30,
      }),
    );

    const resultado = await service.scan(AGORA);

    expect(resultado.lembretes).toBe(1);
    expect(prisma.agendaEvent.update).toHaveBeenCalledWith({
      where: { id: EVENTO_ID },
      data: { reminded30StartsAt: novoInicio },
    });
  });

  it('avisa só o dono do evento @spec:AC-270', async () => {
    eventos.push(evento());

    await service.scan(AGORA);

    const criacao = notifications.create.mock.calls[0][0] as {
      userId: string;
      tenantId: string;
    };

    expect(criacao.userId).toBe(DONO_ID);
    expect(criacao.tenantId).toBe(TENANT_ID);
  });

  it.each([
    { inicio: INICIO_30, minutos: 30 },
    { inicio: INICIO_5, minutos: 5 },
  ])(
    'avisa cada participante uma vez, $minutos minutos antes @spec:AC-299',
    async ({ inicio, minutos }) => {
      eventos.push(
        evento({
          startsAt: inicio,
          participants: [
            { user: pessoa(DONO_ID) },
            { user: pessoa(ADMIN_ID) },
            { user: pessoa(PARTICIPANT_ID) },
            { user: pessoa(PARTICIPANT_ID) },
          ],
        }),
      );

      const resultado = await service.scan(AGORA);
      const chamadas = notifications.create.mock.calls
        .map(([dados]) => dados)
        .filter(
          (dados) =>
            dados.type === NOTIFICATION_TYPES.agendaReminder &&
            dados.title === `Reunião em ${minutos} minutos`,
        );
      const destinatarios = chamadas.map((dados) => dados.userId);

      // O evento a 4 minutos entra nas janelas de 30 e de 5 na mesma
      // varredura; o filtro acima separa o aviso que este cenário verifica.
      expect(resultado.lembretes).toBe(minutos === 5 ? 6 : 3);
      expect(new Set(destinatarios)).toEqual(
        new Set([DONO_ID, ADMIN_ID, PARTICIPANT_ID]),
      );
      expect(destinatarios).toHaveLength(3);
    },
  );

  it('transforma a tarefa vencida em notificação @spec:AC-271', async () => {
    tarefas.push(tarefa());

    const resultado = await service.scan(AGORA);

    expect(resultado.tarefas).toBe(1);
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: DONO_ID,
        type: NOTIFICATION_TYPES.leadTaskDue,
        title: 'Tarefa vencida',
        link: `/pipeline?lead=${LEAD_ID}`,
      }),
    );
    expect(prisma.leadTask.update).toHaveBeenCalledWith({
      where: { id: TAREFA_ID },
      data: { notifiedAt: AGORA },
    });
  });

  it('não avisa a mesma tarefa de novo @spec:AC-271', async () => {
    // A tarefa já foi notificada — a consulta do banco já a exclui, mas o
    // teste garante o contrato do filtro.
    const consulta = prisma.leadTask.findMany;

    await service.scan(AGORA);

    expect(consulta).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          notifiedAt: null,
          doneAt: null,
        }),
      }),
    );
  });

  describe('preferência de notificação', () => {
    it('não avisa quem desligou e avisa os demais no app e por e-mail @spec:AC-396', async () => {
      eventos.push(
        evento({
          participants: [
            { user: pessoa(ADMIN_ID) },
            { user: pessoa(PARTICIPANT_ID) },
          ],
          notificationSettings: [{ userId: PARTICIPANT_ID, enabled: false }],
        }),
      );

      const resultado = await service.scan(AGORA);

      expect(resultado.lembretes).toBe(2);

      const avisados = notifications.create.mock.calls.map(
        ([dados]) => dados.userId,
      );
      expect(new Set(avisados)).toEqual(new Set([DONO_ID, ADMIN_ID]));

      const destinatarios = mail.sendAgendaReminder.mock.calls.map(
        ([dados]) => dados.to,
      );
      expect(new Set(destinatarios)).toEqual(
        new Set(['ana@tenant.test', 'bruno@tenant.test']),
      );
      expect(destinatarios).not.toContain('carla@tenant.test');
    });

    it('quem desligou e depois religou antes do disparo volta a receber @spec:AC-396', async () => {
      eventos.push(
        evento({
          participants: [{ user: pessoa(PARTICIPANT_ID) }],
          notificationSettings: [{ userId: PARTICIPANT_ID, enabled: true }],
        }),
      );

      await service.scan(AGORA);

      const avisados = notifications.create.mock.calls.map(
        ([dados]) => dados.userId,
      );
      expect(new Set(avisados)).toEqual(new Set([DONO_ID, PARTICIPANT_ID]));
    });

    it('com todos desligados marca o horário e religar depois não reenvia @spec:AC-399', async () => {
      eventos.push(
        evento({
          participants: [{ user: pessoa(PARTICIPANT_ID) }],
          notificationSettings: [
            { userId: DONO_ID, enabled: false },
            { userId: PARTICIPANT_ID, enabled: false },
          ],
        }),
      );

      const primeira = await service.scan(AGORA);

      expect(primeira.lembretes).toBe(0);
      expect(notifications.create).not.toHaveBeenCalled();
      expect(mail.sendAgendaReminder).not.toHaveBeenCalled();
      expect(prisma.agendaEvent.update).toHaveBeenCalledWith({
        where: { id: EVENTO_ID },
        data: { reminded30StartsAt: INICIO_30 },
      });

      // Religa e roda de novo: o horário já está marcado, então não reenvia.
      Object.assign(eventos[0], { notificationSettings: [] });

      const segunda = await service.scan(AGORA);

      expect(segunda.lembretes).toBe(0);
      expect(notifications.create).not.toHaveBeenCalled();
    });
  });

  describe('aviso ao cliente', () => {
    it('avisa o cliente quando a flag está ligada e o contato principal tem e-mail @spec:AC-397', async () => {
      eventos.push(
        evento({
          tenantLeadId: LEAD_ID,
          tenantLead: {
            lead: {
              contacts: [
                { name: 'Solar Villa', email: 'contato@solarvilla.test' },
              ],
            },
          },
        }),
      );

      const resultado = await service.scan(AGORA);

      expect(mail.sendAgendaReminder).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'contato@solarvilla.test',
          name: 'Solar Villa',
          link: null,
        }),
      );
      // O cliente não entra na contagem de pessoas avisadas no app.
      expect(resultado.lembretes).toBe(1);
      expect(notifications.create).toHaveBeenCalledTimes(1);
    });

    it('não avisa o cliente com a flag desligada @spec:AC-397', async () => {
      eventos.push(
        evento({
          tenantLeadId: LEAD_ID,
          notifyClient: false,
          tenantLead: {
            lead: {
              contacts: [
                { name: 'Solar Villa', email: 'contato@solarvilla.test' },
              ],
            },
          },
        }),
      );

      await service.scan(AGORA);

      expect(mail.sendAgendaReminder).toHaveBeenCalledTimes(1);
      expect(mail.sendAgendaReminder).not.toHaveBeenCalledWith(
        expect.objectContaining({ to: 'contato@solarvilla.test' }),
      );
    });

    it('não avisa o cliente sem e-mail no contato principal @spec:AC-397', async () => {
      eventos.push(
        evento({
          tenantLeadId: LEAD_ID,
          tenantLead: { lead: { contacts: [] } },
        }),
      );

      await service.scan(AGORA);

      expect(mail.sendAgendaReminder).toHaveBeenCalledTimes(1);
      expect(mail.sendAgendaReminder).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'ana@tenant.test' }),
      );
    });

    it('busca só o contato principal com e-mail @spec:AC-397', async () => {
      eventos.push(evento());

      await service.scan(AGORA);

      const consulta = prisma.agendaEvent.findMany.mock.calls[0][0] as {
        select: {
          tenantLead: {
            select: { lead: { select: { contacts: unknown } } };
          };
        };
      };

      expect(consulta.select.tenantLead.select.lead.select.contacts).toEqual(
        expect.objectContaining({
          where: { isPrimary: true, email: { not: null } },
          take: 1,
        }),
      );
    });
  });

  describe('falha de SMTP', () => {
    it('isola a falha: o aviso no app e a dedup continuam @spec:AC-398', async () => {
      mail.sendAgendaReminder.mockImplementation(
        async ({ to }: { to: string }) => {
          if (to === 'ana@tenant.test') {
            throw new Error('SMTP fora do ar');
          }
        },
      );

      eventos.push(evento({ participants: [{ user: pessoa(ADMIN_ID) }] }));

      const resultado = await service.scan(AGORA);

      expect(resultado.lembretes).toBe(2);
      expect(notifications.create).toHaveBeenCalledTimes(2);
      expect(mail.sendAgendaReminder).toHaveBeenCalledTimes(2);
      expect(prisma.agendaEvent.update).toHaveBeenCalledWith({
        where: { id: EVENTO_ID },
        data: { reminded30StartsAt: INICIO_30 },
      });
    });

    it('a falha no e-mail do cliente não derruba o lembrete @spec:AC-398', async () => {
      mail.sendAgendaReminder.mockImplementation(
        async ({ to }: { to: string }) => {
          if (to === 'contato@solarvilla.test') {
            throw new Error('SMTP fora do ar');
          }
        },
      );

      eventos.push(
        evento({
          tenantLeadId: LEAD_ID,
          tenantLead: {
            lead: {
              contacts: [
                { name: 'Solar Villa', email: 'contato@solarvilla.test' },
              ],
            },
          },
        }),
      );

      const resultado = await service.scan(AGORA);

      expect(resultado.lembretes).toBe(1);
      expect(notifications.create).toHaveBeenCalledTimes(1);
      expect(prisma.agendaEvent.update).toHaveBeenCalledTimes(1);
    });
  });

  describe('agenda pessoal', () => {
    it('envia lembrete de evento pessoal apenas para o dono apontando para /agenda-pessoal', async () => {
      eventos.push(
        evento({
          scope: 'PERSONAL',
          participants: [{ user: pessoa(ADMIN_ID) }],
        }),
      );

      const resultado = await service.scan(AGORA);

      expect(resultado.lembretes).toBe(1);
      expect(notifications.create).toHaveBeenCalledTimes(1);
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: DONO_ID,
          link: '/agenda-pessoal',
        }),
      );
      expect(mail.sendAgendaReminder).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'ana@tenant.test',
          link: '/agenda-pessoal',
        }),
      );
    });
  });

  describe('lembrete repetitivo até concluir', () => {
    /** Faz a varredura enxergar `eventos` como candidatos repetitivos. */
    function usarRepetitivos() {
      prisma.agendaEvent.findMany.mockImplementation(
        async ({ where }: { where: Record<string, unknown> }) => {
          if (
            where.startsAt &&
            typeof where.startsAt === 'object' &&
            'gt' in (where.startsAt as Record<string, unknown>)
          ) {
            return [];
          }

          return eventos;
        },
      );
    }

    function eventoRepetitivo(overrides: Record<string, unknown> = {}) {
      return evento({
        startsAt: new Date('2026-11-28T13:00:00.000Z'),
        reminderIntervalMinutes: 10,
        nextReminderAt: new Date('2026-11-28T13:25:00.000Z'),
        participants: [{ userId: ADMIN_ID }],
        ...overrides,
      });
    }

    it('dispara para dono e participantes, respeita o mute e avança o intervalo @spec:AC-505', async () => {
      eventos.push(
        eventoRepetitivo({
          notificationSettings: [{ userId: ADMIN_ID, enabled: false }],
        }),
      );
      usarRepetitivos();

      const resultado = await service.scan(AGORA);

      expect(resultado.repetitivos).toBe(1);
      expect(notifications.create).toHaveBeenCalledTimes(1);
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: TENANT_ID,
          userId: DONO_ID,
          title: 'Lembrete: Reunião com Solar Villa',
          link: '/agenda',
        }),
      );
      expect(prisma.agendaEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: EVENTO_ID },
          data: {
            nextReminderAt: new Date(AGORA.getTime() + 10 * 60_000),
          },
        }),
      );
    });

    it('agenda pessoal avisa só o dono e aponta para /agenda-pessoal @spec:AC-505', async () => {
      eventos.push(eventoRepetitivo({ scope: 'PERSONAL' }));
      usarRepetitivos();

      const resultado = await service.scan(AGORA);

      expect(resultado.repetitivos).toBe(1);
      expect(notifications.create).toHaveBeenCalledTimes(1);
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: DONO_ID,
          link: '/agenda-pessoal',
        }),
      );
    });

    it('a consulta só pega evento ativo, iniciado, não concluído e vencido @spec:AC-506', async () => {
      usarRepetitivos();

      const resultado = await service.scan(AGORA);
      const consulta = prisma.agendaEvent.findMany.mock.calls.find(
        ([{ where }]) => {
          const startsAt = where.startsAt as Record<string, unknown> | undefined;
          return Boolean(startsAt) && !('gt' in (startsAt ?? {}));
        },
      )?.[0] as { where: Record<string, unknown> };

      expect(consulta).toBeDefined();
      expect(consulta.where).toMatchObject({
        reminderIntervalMinutes: { not: null },
        completedAt: null,
        deletedAt: null,
        startsAt: { lte: AGORA },
        nextReminderAt: { lte: AGORA },
      });
      expect(resultado.repetitivos).toBe(0);
      expect(notifications.create).not.toHaveBeenCalled();
    });

    it('repetição não envia e-mail @spec:AC-507', async () => {
      eventos.push(eventoRepetitivo());
      usarRepetitivos();

      await service.scan(AGORA);

      expect(notifications.create).toHaveBeenCalled();
      expect(mail.sendAgendaReminder).not.toHaveBeenCalled();
    });
  });
});
