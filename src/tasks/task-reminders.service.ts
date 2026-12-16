import { Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { MailService } from '../mail/mail.service.js';
import {
  NOTIFICATION_TYPES,
  NotificationsService,
} from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateTaskReminderDto } from './dto/task-reminder.dto.js';
import { TASK_ERROR_CODES } from './task-errors.js';
import { isUuid } from './task-ids.js';
import { TaskPagesService } from './task-pages.service.js';

/** Lembrete como o painel exibe. */
export interface TaskReminderResponse {
  id: string;
  task_id: string;
  remind_at: Date;
  /** `null` enquanto o lembrete não disparou. */
  sent_at: Date | null;
}

/** Resultado de uma varredura de lembretes. */
export interface TaskReminderScanResult {
  /** Lembretes disparados nesta varredura. */
  lembretes: number;
}

/**
 * Lembretes de tarefa.
 *
 * **Sem notificação por padrão**: o aviso só existe quando a pessoa cria o
 * próprio lembrete (AC-404). Cada pessoa vê, cria e cancela só os seus — o
 * lembrete de outra pessoa responde "não encontrado" (ASM-134).
 *
 * A varredura (`scan`) roda a cada minuto na fila `task-reminders`, dispara
 * uma única vez por lembrete (`sentAt`) e isola falha de SMTP: a notificação
 * no app já foi criada e o lembrete fica marcado como enviado (AC-407).
 * Tarefa concluída não avisa e o lembrete fica pendente (AC-408).
 */
@Injectable()
export class TaskRemindersService {
  private readonly logger = new Logger(TaskRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pages: TaskPagesService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  /** `GET /tasks/:id/reminders` — só os meus lembretes nesta tarefa. */
  async list(user: AuthUser, taskId: string): Promise<TaskReminderResponse[]> {
    const tarefa = await this.loadTask(user, taskId);

    return this.listMine(tarefa.id, user.userId);
  }

  /** `POST /tasks/:id/reminders` — cria um lembrete só para mim. */
  async create(
    user: AuthUser,
    taskId: string,
    dto: CreateTaskReminderDto,
  ): Promise<TaskReminderResponse[]> {
    const tarefa = await this.loadTask(user, taskId);
    const instante = new Date(dto.remind_at);

    if (Number.isNaN(instante.getTime()) || instante.getTime() <= Date.now()) {
      throw new BusinessException(
        400,
        'VALIDATION_ERROR',
        'O lembrete precisa ser um instante futuro.',
      );
    }

    await this.prisma.taskReminder.create({
      data: {
        tenantId: user.tenantId,
        taskId: tarefa.id,
        userId: user.userId,
        remindAt: instante,
      },
    });

    return this.listMine(tarefa.id, user.userId);
  }

  /** `DELETE /tasks/:id/reminders/:reminderId` — cancela o meu lembrete. */
  async remove(
    user: AuthUser,
    taskId: string,
    reminderId: string,
  ): Promise<{ deleted: true; id: string }> {
    const tarefa = await this.loadTask(user, taskId);

    const lembrete = isUuid(reminderId)
      ? await this.prisma.taskReminder.findFirst({
          where: { id: reminderId, taskId: tarefa.id, userId: user.userId },
          select: { id: true },
        })
      : null;

    if (!lembrete) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.reminderNotFound,
        'Lembrete não encontrado nesta tarefa.',
      );
    }

    await this.prisma.taskReminder.delete({ where: { id: lembrete.id } });

    return { deleted: true, id: lembrete.id };
  }

  /**
   * Procura os lembretes que chegaram na hora e dispara os avisos.
   *
   * @param agora instante de referência (o job passa o relógio dele).
   */
  async scan(agora: Date = new Date()): Promise<TaskReminderScanResult> {
    const pendentes = await this.prisma.taskReminder.findMany({
      where: {
        remindAt: { lte: agora },
        sentAt: null,
        // Tarefa excluída não avisa: o lembrete fica pendente para o caso de
        // o "Desfazer" devolver a tarefa.
        task: { deletedAt: null, page: { deletedAt: null } },
      },
      select: {
        id: true,
        tenantId: true,
        userId: true,
        remindAt: true,
        user: { select: { name: true, email: true } },
        task: {
          select: {
            id: true,
            pageId: true,
            title: true,
            completedAt: true,
          },
        },
      },
    });

    let disparados = 0;

    for (const lembrete of pendentes) {
      // Tarefa concluída não avisa; o lembrete fica pendente para o caso de
      // a tarefa ser reaberta.
      if (lembrete.task.completedAt) {
        continue;
      }

      await this.notifications.create({
        tenantId: lembrete.tenantId,
        userId: lembrete.userId,
        type: NOTIFICATION_TYPES.taskReminder,
        title: 'Lembrete de tarefa',
        body: `${lembrete.task.title} · ${formatarInstante(lembrete.remindAt)}`,
        link: `/tarefas/${lembrete.task.pageId}?task=${lembrete.task.id}`,
      });

      await this.enviarEmail(() =>
        this.mail.sendTaskReminder({
          to: lembrete.user.email,
          name: lembrete.user.name,
          taskTitle: lembrete.task.title,
          remindAt: lembrete.remindAt,
          link: `/tarefas/${lembrete.task.pageId}?task=${lembrete.task.id}`,
        }),
      );

      await this.prisma.taskReminder.update({
        where: { id: lembrete.id },
        data: { sentAt: agora },
      });

      disparados += 1;
    }

    if (disparados > 0) {
      this.logger.log(`Lembretes de tarefa disparados: ${disparados}`);
    }

    return { lembretes: disparados };
  }

  // ------------------------------------------------------------------ interno

  private async listMine(
    taskId: string,
    userId: string,
  ): Promise<TaskReminderResponse[]> {
    const lembretes = await this.prisma.taskReminder.findMany({
      where: { taskId, userId },
      orderBy: [{ remindAt: 'asc' }, { id: 'asc' }],
      select: { id: true, taskId: true, remindAt: true, sentAt: true },
    });

    return lembretes.map((lembrete) => ({
      id: lembrete.id,
      task_id: lembrete.taskId,
      remind_at: lembrete.remindAt,
      sent_at: lembrete.sentAt,
    }));
  }

  private async loadTask(
    user: AuthUser,
    taskId: string,
  ): Promise<{ id: string; pageId: string }> {
    const tarefa = isUuid(taskId)
      ? await this.prisma.task.findFirst({
          where: {
            id: taskId,
            tenantId: user.tenantId,
            deletedAt: null,
            page: { deletedAt: null },
          },
          select: { id: true, pageId: true },
        })
      : null;

    if (!tarefa) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.taskNotFound,
        'Tarefa não encontrada nesta corporação.',
      );
    }

    await this.pages.assertCanReadPage(user, tarefa.pageId);

    return tarefa;
  }

  /** Envia o e-mail sem derrubar o lembrete: SMTP fora do ar vira aviso no log. */
  private async enviarEmail(enviar: () => Promise<void>): Promise<void> {
    try {
      await enviar();
    } catch (error) {
      this.logger.warn(
        `Falha ao enviar o e-mail do lembrete de tarefa: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

/** Data e hora no fuso do produto (America/Sao_Paulo). */
function formatarInstante(instante: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(instante);
}
