import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  NOTIFICATION_TYPES,
  NotificationsService,
} from '../notifications/notifications.service.js';

/** Janela do lembrete "reunião em 30 minutos" (minutos). */
export const REMINDER_30_MINUTES = 30;

/** Janela do lembrete "reunião em 5 minutos" (minutos). */
export const REMINDER_5_MINUTES = 5;

/** Resultado de uma varredura de lembretes. */
export interface ReminderScanResult {
  /** Lembretes de reunião disparados nesta varredura. */
  lembretes: number;
  /** Tarefas de lead que venceram e viraram notificação. */
  tarefas: number;
}

/**
 * Varredura dos lembretes (ADR-008).
 *
 * O job roda a cada minuto e procura dois tipos de aviso:
 *
 * 1. **Reunião em 30 e 5 minutos** — a notificação vai para cada
 *    **participante** do evento: quem não participa não recebe o lembrete.
 *    Eventos antigos sem relação continuam avisando o dono (AC-270/AC-299).
 * 2. **Tarefa de lead vencida** — a notificação vai para quem criou a tarefa,
 *    porque o alerta de lead é privado (AC-271).
 *
 * A dedup do lembrete de reunião é por **(evento, horário)**: o evento guarda
 * o início para o qual o lembrete já disparou. Se a reunião for adiada, o
 * horário muda e o lembrete dispara de novo (Q-040).
 *
 * A lógica vive aqui — e não no processor da fila — para poder ser testada
 * sem Redis.
 */
@Injectable()
export class AgendaRemindersService {
  private readonly logger = new Logger(AgendaRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Procura os avisos que estão na hora e dispara as notificações.
   *
   * @param agora instante de referência (o job passa o relógio dele).
   */
  async scan(agora: Date = new Date()): Promise<ReminderScanResult> {
    const lembretes =
      (await this.dispararLembretesDeReuniao(agora, REMINDER_30_MINUTES)) +
      (await this.dispararLembretesDeReuniao(agora, REMINDER_5_MINUTES));
    const tarefas = await this.dispararTarefasVencidas(agora);

    if (lembretes > 0 || tarefas > 0) {
      this.logger.log(
        `Lembretes disparados: ${lembretes} de reunião, ${tarefas} de tarefa`,
      );
    }

    return { lembretes, tarefas };
  }

  /**
   * Lembrete de reunião: dispara uma vez para cada participante.
   *
   * A janela é `(agora, agora + minutos]` — quem roda atrasado ainda avisa,
   * e a dedup garante que não repita.
   */
  private async dispararLembretesDeReuniao(
    agora: Date,
    minutos: number,
  ): Promise<number> {
    const limite = new Date(agora.getTime() + minutos * 60_000);

    const candidatos = await this.prisma.agendaEvent.findMany({
      where: {
        startsAt: { gt: agora, lte: limite },
      },
      select: {
        id: true,
        tenantId: true,
        ownerUserId: true,
        title: true,
        startsAt: true,
        reminded30StartsAt: true,
        reminded5StartsAt: true,
        participants: { select: { userId: true } },
      },
    });

    let disparados = 0;

    for (const evento of candidatos) {
      // A dedup é por (evento, horário): se o evento foi adiado, o
      // lembrete precisa tocar de novo no novo horário.
      const jaAvisado =
        minutos === REMINDER_30_MINUTES
          ? evento.reminded30StartsAt
          : evento.reminded5StartsAt;

      if (jaAvisado && jaAvisado.getTime() === evento.startsAt.getTime()) {
        continue;
      }

      const destinatarios = new Set([
        evento.ownerUserId,
        ...evento.participants.map((participante) => participante.userId),
      ]);

      for (const userId of destinatarios) {
        await this.notifications.create({
          tenantId: evento.tenantId,
          userId,
          type: NOTIFICATION_TYPES.agendaReminder,
          title: `Reunião em ${minutos} minutos`,
          body: `${evento.title} · ${formatarHora(evento.startsAt)}`,
          link: '/agenda',
        });
      }

      await this.prisma.agendaEvent.update({
        where: { id: evento.id },
        data:
          minutos === REMINDER_30_MINUTES
            ? { reminded30StartsAt: evento.startsAt }
            : { reminded5StartsAt: evento.startsAt },
      });

      disparados += destinatarios.size;
    }

    return disparados;
  }

  /**
   * Tarefa de lead vencida: vira notificação para quem criou.
   *
   * A tarefa concluída (`doneAt`) nunca avisa — e a marcada em `notifiedAt`
   * não avisa de novo.
   */
  private async dispararTarefasVencidas(agora: Date): Promise<number> {
    const tarefas = await this.prisma.leadTask.findMany({
      where: {
        dueAt: { lte: agora },
        doneAt: null,
        notifiedAt: null,
      },
      select: {
        id: true,
        tenantId: true,
        userId: true,
        tenantLeadId: true,
        title: true,
        dueAt: true,
        tenantLead: {
          select: { lead: { select: { companyName: true, tradeName: true } } },
        },
      },
    });

    let disparados = 0;

    for (const tarefa of tarefas) {
      const nomeLead =
        tarefa.tenantLead.lead.companyName ??
        tarefa.tenantLead.lead.tradeName ??
        'lead';

      await this.notifications.create({
        tenantId: tarefa.tenantId,
        userId: tarefa.userId,
        type: NOTIFICATION_TYPES.leadTaskDue,
        title: 'Tarefa vencida',
        body: `${tarefa.title} · ${nomeLead}`,
        link: `/pipeline?lead=${tarefa.tenantLeadId}`,
      });

      await this.prisma.leadTask.update({
        where: { id: tarefa.id },
        data: { notifiedAt: agora },
      });

      disparados += 1;
    }

    return disparados;
  }
}

/** Hora do evento no fuso do produto (America/Sao_Paulo, UTC-3). */
function formatarHora(instante: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(instante);
}
