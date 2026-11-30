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

/** Instante de referência dos testes — 13:30 UTC. */
const AGORA = new Date('2026-11-28T13:30:00.000Z');

/** Evento das 14:00 UTC (30 minutos de distância). */
const INICIO_30 = new Date('2026-11-28T14:00:00.000Z');

/** Evento das 13:34 UTC (4 minutos de distância). */
const INICIO_5 = new Date('2026-11-28T13:34:00.000Z');

/** Evento do banco como o serviço resolve. */
function evento(overrides: Record<string, unknown> = {}) {
  return {
    id: EVENTO_ID,
    tenantId: TENANT_ID,
    ownerUserId: DONO_ID,
    tenantLeadId: null,
    title: 'Reunião com Solar Villa',
    description: null,
    location: null,
    startsAt: INICIO_30,
    endsAt: new Date('2026-11-28T15:00:00.000Z'),
    reminded30StartsAt: null,
    reminded5StartsAt: null,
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
        update: vi.fn().mockResolvedValue({}),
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
    service = new AgendaRemindersService(
      prisma as unknown as PrismaService,
      notifications as unknown as NotificationsService,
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

  it('transforma a tarefa vencida em notificação @spec:AC-271', async () => {
    tarefas.push(tarefa());

    const resultado = await service.scan(AGORA);

    expect(resultado.tarefas).toBe(1);
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: DONO_ID,
        type: NOTIFICATION_TYPES.leadTaskDue,
        title: 'Tarefa vencida',
        link: `/leads/${LEAD_ID}`,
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
});
