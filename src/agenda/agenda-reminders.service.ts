import { Injectable, Logger } from '@nestjs/common';
import { MailService } from '../mail/mail.service.js';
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
  /** Lembretes repetitivos até concluir disparados nesta varredura. */
  repetitivos: number;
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
 *    Quem desligou a notificação do evento não recebe nem o aviso no app nem
 *    o e-mail (AC-396); os demais recebem os dois. O cliente do lead recebe
 *    e-mail quando o dono deixou `notifyClient` ligado e o contato principal
 *    tem e-mail (AC-397).
 * 2. **Tarefa de lead vencida** — a notificação vai para quem criou a tarefa,
 *    porque o alerta de lead é privado (AC-271).
 *
 * A dedup do lembrete de reunião é por **(evento, horário)**: o evento guarda
 * o início para o qual o lembrete já disparou. Se a reunião for adiada, o
 * horário muda e o lembrete dispara de novo (Q-040). O mute é um filtro na
 * hora de enviar: a dedup é gravada mesmo quando ninguém recebe, então
 * religar depois do disparo não reenvia (ASM-123).
 *
 * Falha de SMTP é isolada por destinatário: o aviso no app já foi criado e a
 * varredura continua (AC-398).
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
    private readonly mail: MailService,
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
    const repetitivos = await this.dispararLembretesRepetitivos(agora);
    const tarefas = await this.dispararTarefasVencidas(agora);

    if (lembretes > 0 || repetitivos > 0 || tarefas > 0) {
      this.logger.log(
        `Lembretes disparados: ${lembretes} de reunião, ${repetitivos} repetitivos, ${tarefas} de tarefa`,
      );
    }

    return { lembretes, repetitivos, tarefas };
  }

  /**
   * Lembrete repetitivo até concluir (AC-505): evento com intervalo definido,
   * já iniciado, não concluído/excluído e com `nextReminderAt` vencido.
   *
   * Notifica dono e participantes (agenda pessoal só o dono; quem desligou a
   * notificação do evento fica de fora) e avança `nextReminderAt` para
   * `agora + intervalo`. A repetição é só no app + push, sem e-mail (AC-507).
   */
  private async dispararLembretesRepetitivos(agora: Date): Promise<number> {
    const candidatos = await this.prisma.agendaEvent.findMany({
      where: {
        reminderIntervalMinutes: { not: null },
        completedAt: null,
        deletedAt: null,
        startsAt: { lte: agora },
        nextReminderAt: { lte: agora },
      },
      select: {
        id: true,
        tenantId: true,
        scope: true,
        title: true,
        startsAt: true,
        reminderIntervalMinutes: true,
        owner: { select: { id: true } },
        participants: { select: { userId: true } },
        notificationSettings: { select: { userId: true, enabled: true } },
      },
    });

    let disparados = 0;

    for (const evento of candidatos) {
      const intervalo = evento.reminderIntervalMinutes;

      if (!intervalo || intervalo <= 0) {
        continue;
      }

      const desligados = new Set(
        evento.notificationSettings
          .filter((preferencia) => !preferencia.enabled)
          .map((preferencia) => preferencia.userId),
      );

      // Dono e participantes (na agenda pessoal, só o dono recebe).
      const pessoas = new Set<string>([evento.owner.id]);
      if (evento.scope !== 'PERSONAL') {
        for (const participante of evento.participants) {
          pessoas.add(participante.userId);
        }
      }

      const destinatarios = [...pessoas].filter(
        (userId) => !desligados.has(userId),
      );
      const linkAgenda =
        evento.scope === 'PERSONAL' ? '/agenda-pessoal' : '/agenda';

      for (const userId of destinatarios) {
        await this.notifications.create({
          tenantId: evento.tenantId,
          userId,
          type: NOTIFICATION_TYPES.agendaReminder,
          title: `Lembrete: ${evento.title}`,
          body: `Ainda pendente · ${formatarHora(evento.startsAt)}`,
          link: linkAgenda,
        });
      }

      await this.prisma.agendaEvent.update({
        where: { id: evento.id },
        data: {
          nextReminderAt: new Date(agora.getTime() + intervalo * 60_000),
        },
      });

      disparados += destinatarios.length;
    }

    return disparados;
  }

  /**
   * Lembrete de reunião: dispara uma vez para cada pessoa que ficou ligada.
   *
   * A janela é `(agora, agora + minutos]` — quem roda atrasado ainda avisa,
   * e a dedup garante que não repita. Quem desligou a notificação do evento
   * fica de fora; o cliente do lead entra só quando o dono deixou a flag
   * ligada e o contato principal tem e-mail.
   */
  private async dispararLembretesDeReuniao(
    agora: Date,
    minutos: number,
  ): Promise<number> {
    const limite = new Date(agora.getTime() + minutos * 60_000);

    const candidatos = await this.prisma.agendaEvent.findMany({
      where: {
        startsAt: { gt: agora, lte: limite },
        deletedAt: null,
      },
      select: {
        id: true,
        tenantId: true,
        scope: true,
        title: true,
        location: true,
        startsAt: true,
        notifyClient: true,
        reminded30StartsAt: true,
        reminded5StartsAt: true,
        owner: { select: { id: true, name: true, email: true } },
        participants: {
          select: { user: { select: { id: true, name: true, email: true } } },
        },
        notificationSettings: { select: { userId: true, enabled: true } },
        tenantLead: {
          select: {
            lead: {
              select: {
                contacts: {
                  where: { isPrimary: true, email: { not: null } },
                  select: { name: true, email: true },
                  take: 1,
                },
              },
            },
          },
        },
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

      const desligados = new Set(
        evento.notificationSettings
          .filter((preferencia) => !preferencia.enabled)
          .map((preferencia) => preferencia.userId),
      );

      // Dono e participantes (na agenda pessoal, só o dono recebe).
      const pessoas = new Map<string, { name: string; email: string }>();
      pessoas.set(evento.owner.id, {
        name: evento.owner.name,
        email: evento.owner.email,
      });

      if (evento.scope !== 'PERSONAL') {
        for (const participante of evento.participants) {
          pessoas.set(participante.user.id, {
            name: participante.user.name,
            email: participante.user.email,
          });
        }
      }

      const destinatarios = [...pessoas].filter(
        ([userId]) => !desligados.has(userId),
      );
      const linkAgenda =
        evento.scope === 'PERSONAL' ? '/agenda-pessoal' : '/agenda';

      for (const [userId, pessoa] of destinatarios) {
        await this.notifications.create({
          tenantId: evento.tenantId,
          userId,
          type: NOTIFICATION_TYPES.agendaReminder,
          title: `Reunião em ${minutos} minutos`,
          body: `${evento.title} · ${formatarHora(evento.startsAt)}`,
          link: linkAgenda,
        });

        await this.enviarEmail(() =>
          this.mail.sendAgendaReminder({
            to: pessoa.email,
            name: pessoa.name,
            eventTitle: evento.title,
            startsAt: evento.startsAt,
            minutes: minutos,
            location: evento.location,
            link: linkAgenda,
          }),
        );
      }

      // O cliente do lead recebe o mesmo aviso, sem link interno.
      const contato = evento.tenantLead?.lead.contacts[0] ?? null;
      const emailCliente = contato?.email ?? null;
      const nomeCliente = contato?.name ?? '';

      if (evento.notifyClient && emailCliente) {
        await this.enviarEmail(() =>
          this.mail.sendAgendaReminder({
            to: emailCliente,
            name: nomeCliente,
            eventTitle: evento.title,
            startsAt: evento.startsAt,
            minutes: minutos,
            location: evento.location,
            link: null,
          }),
        );
      }

      await this.prisma.agendaEvent.update({
        where: { id: evento.id },
        data:
          minutos === REMINDER_30_MINUTES
            ? { reminded30StartsAt: evento.startsAt }
            : { reminded5StartsAt: evento.startsAt },
      });

      // A contagem é de pessoas avisadas no app — o e-mail do cliente não entra.
      disparados += destinatarios.length;
    }

    return disparados;
  }

  /**
   * Envia o e-mail sem derrubar o lembrete: SMTP fora do ar vira aviso no
   * log e o aviso no app (já criado) continua valendo.
   */
  private async enviarEmail(enviar: () => Promise<void>): Promise<void> {
    try {
      await enviar();
    } catch (error) {
      this.logger.warn(
        `Falha ao enviar o e-mail do lembrete: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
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
