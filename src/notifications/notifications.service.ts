import { Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { wonDealConditions } from '../finance/won-stage.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PushService } from '../push/push.service.js';
import { RealtimeEventsService } from '../realtime/realtime-events.service.js';

/** Resposta de `GET /notifications` — a lista e o contador de não lidas. */
export interface NotificationListResponse {
  items: NotificationResponse[];
  unread_count: number;
}

/** Resposta de `GET /notifications` — a lista e o contador de não lidas. */
export interface NotificationListResponse {
  items: NotificationResponse[];
  unread_count: number;
}

/** Notificação como a tela a exibe. */
export interface NotificationResponse {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: Date | null;
  created_at: Date;
}

/** Tarefa (alerta) de lead como a tela a exibe. */
export interface LeadTaskResponse {
  id: string;
  tenant_lead_id: string;
  title: string;
  due_at: Date;
  done_at: Date | null;
}

/** Tipos de notificação. */
export const NOTIFICATION_TYPES = {
  agendaReminder: 'AGENDA_REMINDER',
  leadTaskDue: 'LEAD_TASK_DUE',
  taskReminder: 'TASK_REMINDER',
  pipelineChanged: 'PIPELINE_CHANGED',
  agendaChanged: 'AGENDA_CHANGED',
  adminBroadcast: 'ADMIN_BROADCAST',
  adminPush: 'ADMIN_PUSH',
  /** Negócio entrou em Ganho: aviso para o Financeiro faturar (ADR-011). */
  dealWon: 'DEAL_WON',
} as const;

/** Erros de contrato das notificações. */
export const NOTIFICATION_ERROR_CODES = {
  notFound: 'NOTIFICATION_NOT_FOUND',
  forbidden: 'FORBIDDEN',
  taskNotFound: 'TASK_NOT_FOUND',
  leadNotFound: 'LEAD_NOT_FOUND',
} as const;

/**
 * Notificações do sino e alertas (tarefas) de lead.
 *
 * A notificação é **pessoal** (`userId`). O alerta de lead é privado de quem
 * criou — o Administrador enxerga todos, o resto do time não (ADR-010).
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeEventsService,
    private readonly push: PushService,
  ) {}

  /**
   * `GET /notifications` — as notificações da pessoa e o contador de não lidas.
   *
   * A lista e o contador vêm na mesma resposta (contrato 3.10.7): o sino
   * mostra o número e a central lista as linhas — uma consulta só.
   */
  async list(
    user: AuthUser,
    unreadOnly = false,
  ): Promise<NotificationListResponse> {
    const notificacoes = await this.prisma.notification.findMany({
      where: {
        tenantId: user.tenantId,
        userId: user.userId,
        ...(unreadOnly ? { readAt: null } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const items = notificacoes.map(toNotificationResponse);

    const unreadCount = await this.prisma.notification.count({
      where: { tenantId: user.tenantId, userId: user.userId, readAt: null },
    });

    return { items, unread_count: unreadCount };
  }

  /** `GET /notifications/unread-count` — quantas não lidas. */
  async unreadCount(user: AuthUser): Promise<number> {
    return this.prisma.notification.count({
      where: { tenantId: user.tenantId, userId: user.userId, readAt: null },
    });
  }

  /** `POST /notifications/:id/read` — marca uma como lida. */
  async markRead(user: AuthUser, id: string): Promise<NotificationResponse> {
    const notificacao = await this.prisma.notification.findFirst({
      where: { id, tenantId: user.tenantId, userId: user.userId },
    });

    if (!notificacao) {
      throw new BusinessException(
        404,
        NOTIFICATION_ERROR_CODES.notFound,
        'Notificação não encontrada.',
      );
    }

    const atualizada = await this.prisma.notification.update({
      where: { id },
      data: { readAt: notificacao.readAt ?? new Date() },
    });

    return toNotificationResponse(atualizada);
  }

  /** `POST /notifications/read-all` — marca todas como lidas. */
  async markAllRead(user: AuthUser): Promise<{ updated: number }> {
    const { count } = await this.prisma.notification.updateMany({
      where: { tenantId: user.tenantId, userId: user.userId, readAt: null },
      data: { readAt: new Date() },
    });

    return { updated: count };
  }

  /**
   * Cria uma notificação e a publica no tempo real.
   *
   * É o caminho único de criação: assim toda notificação que chega no sino
   * também chega no fluxo SSE da própria pessoa **e** no aparelho dela.
   *
   * `options.push === false` deixa o disparo do aviso no aparelho para quem
   * chamou — é o caso do envio personalizado, que precisa devolver o
   * resultado por aparelho na mesma resposta.
   */
  async create(
    params: {
      tenantId: string;
      userId: string;
      type: string;
      title: string;
      body?: string;
      link?: string;
    },
    options: { push?: boolean } = {},
  ): Promise<NotificationResponse> {
    const notificacao = await this.prisma.notification.create({
      data: {
        tenantId: params.tenantId,
        userId: params.userId,
        type: params.type,
        title: params.title,
        body: params.body ?? null,
        link: params.link ?? null,
      },
    });

    const resposta = toNotificationResponse(notificacao);

    this.realtime.emit({
      tenantId: params.tenantId,
      userId: params.userId,
      type: 'notification',
      payload: resposta,
    });

    // O aviso no aparelho não pode atrasar a resposta da API: o envio sai em
    // segundo plano e cada entrega fica registrada no rastro de push.
    if (options.push === false) {
      return resposta;
    }

    void this.push
      .dispatch({
        tenantId: params.tenantId,
        userId: params.userId,
        title: params.title,
        body: params.body ?? null,
        link: params.link ?? null,
        notificationId: resposta.id,
      })
      .catch((erro: unknown) => {
        this.logger.error(
          `Falha ao enviar o aviso para o aparelho: ${
            erro instanceof Error ? erro.message : String(erro)
          }`,
        );
      });

    return resposta;
  }

  /**
   * `POST /notifications/broadcast` — o comunicado do Administrador.
   *
   * Cria uma notificação para cada pessoa **ativa** da corporação (e o aviso no
   * aparelho de cada uma). Quem não é Administrador não envia.
   */
  async broadcast(
    user: AuthUser,
    dto: { title: string; body: string },
  ): Promise<{ created: number }> {
    if (user.operationalRole !== 'ADMIN') {
      throw new BusinessException(
        403,
        NOTIFICATION_ERROR_CODES.forbidden,
        'Só o Administrador envia comunicado para o time.',
      );
    }

    const pessoas = await this.prisma.user.findMany({
      where: { tenantId: user.tenantId, status: 'ACTIVE' },
      select: { id: true },
    });

    for (const pessoa of pessoas) {
      await this.create({
        tenantId: user.tenantId,
        userId: pessoa.id,
        type: NOTIFICATION_TYPES.adminBroadcast,
        title: dto.title,
        body: dto.body,
        link: '/notificacoes',
      });
    }

    return { created: pessoas.length };
  }

  // ------------------------------------------------------------ tarefas

  /** `GET /leads/:id/tasks` — os alertas do vendedor sobre o lead. */
  async listTasks(
    user: AuthUser,
    tenantLeadId: string,
  ): Promise<LeadTaskResponse[]> {
    await this.assertFinanceCanSeeLead(user, tenantLeadId);
    const tarefas = await this.prisma.leadTask.findMany({
      where: {
        tenantId: user.tenantId,
        tenantLeadId,
        // O alerta é privado: só o criador (ou o Admin) enxerga.
        ...(user.operationalRole === 'ADMIN' ? {} : { userId: user.userId }),
      },
      orderBy: [{ doneAt: 'asc' }, { dueAt: 'asc' }],
    });

    return tarefas.map(toLeadTaskResponse);
  }

  /** `POST /leads/:id/tasks` — o vendedor cria um alerta sobre o lead. */
  async createTask(
    user: AuthUser,
    tenantLeadId: string,
    dto: { title: string; due_at: string },
  ): Promise<LeadTaskResponse> {
    const lead = await this.prisma.tenantLead.findFirst({
      where: {
        id: tenantLeadId,
        tenantId: user.tenantId,
        // O Financeiro só cria alerta em negócio ganho (ADR-011).
        ...(user.operationalRole === 'FINANCEIRO' ? wonDealConditions() : {}),
      },
      select: { id: true },
    });

    if (!lead) {
      throw new BusinessException(
        404,
        NOTIFICATION_ERROR_CODES.leadNotFound,
        'Lead não encontrado nesta corporação.',
      );
    }

    const tarefa = await this.prisma.leadTask.create({
      data: {
        tenantId: user.tenantId,
        tenantLeadId,
        userId: user.userId,
        title: dto.title,
        dueAt: new Date(dto.due_at),
      },
    });

    this.realtime.emit({
      tenantId: user.tenantId,
      userId: user.userId,
      type: 'lead.task.changed',
      payload: toLeadTaskResponse(tarefa),
    });

    return toLeadTaskResponse(tarefa);
  }

  /** `PATCH /leads/:id/tasks/:taskId` — conclui (ou reabre) o alerta. */
  async completeTask(
    user: AuthUser,
    tenantLeadId: string,
    taskId: string,
    done = true,
  ): Promise<LeadTaskResponse> {
    await this.assertFinanceCanSeeLead(user, tenantLeadId);
    const tarefa = await this.prisma.leadTask.findFirst({
      where: { id: taskId, tenantId: user.tenantId, tenantLeadId },
    });

    if (!tarefa) {
      throw new BusinessException(
        404,
        NOTIFICATION_ERROR_CODES.taskNotFound,
        'Alerta não encontrado neste lead.',
      );
    }

    if (tarefa.userId !== user.userId && user.operationalRole !== 'ADMIN') {
      throw new BusinessException(
        403,
        NOTIFICATION_ERROR_CODES.forbidden,
        'Este alerta é de outra pessoa.',
      );
    }

    const atualizada = await this.prisma.leadTask.update({
      where: { id: taskId },
      data: { doneAt: done ? new Date() : null },
    });

    this.realtime.emit({
      tenantId: user.tenantId,
      userId: tarefa.userId,
      type: 'lead.task.changed',
      payload: toLeadTaskResponse(atualizada),
    });

    return toLeadTaskResponse(atualizada);
  }

  /**
   * O Financeiro só enxerga os alertas de negócio ganho do tenant (ADR-011):
   * fora de ganho o lead responde 404, como se não existisse para ele. Os
   * outros papéis seguem sem consulta extra.
   */
  private async assertFinanceCanSeeLead(
    user: AuthUser,
    tenantLeadId: string,
  ): Promise<void> {
    if (user.operationalRole !== 'FINANCEIRO') return;
    const lead = await this.prisma.tenantLead.findFirst({
      where: {
        id: tenantLeadId,
        tenantId: user.tenantId,
        ...wonDealConditions(),
      },
      select: { id: true },
    });
    if (!lead) {
      throw new BusinessException(
        404,
        NOTIFICATION_ERROR_CODES.leadNotFound,
        'Lead não encontrado nesta corporação.',
      );
    }
  }
}

function toNotificationResponse(notificacao: {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
}): NotificationResponse {
  return {
    id: notificacao.id,
    type: notificacao.type,
    title: notificacao.title,
    body: notificacao.body,
    link: notificacao.link,
    read_at: notificacao.readAt,
    created_at: notificacao.createdAt,
  };
}

function toLeadTaskResponse(tarefa: {
  id: string;
  tenantLeadId: string;
  title: string;
  dueAt: Date;
  doneAt: Date | null;
}): LeadTaskResponse {
  return {
    id: tarefa.id,
    tenant_lead_id: tarefa.tenantLeadId,
    title: tarefa.title,
    due_at: tarefa.dueAt,
    done_at: tarefa.doneAt,
  };
}
