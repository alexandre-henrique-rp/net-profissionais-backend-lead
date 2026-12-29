import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { buildUserAvatarUrl } from '../common/avatar.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TASK_ERROR_CODES } from './task-errors.js';
import { isUuid } from './task-ids.js';
import { TaskPagesService } from './task-pages.service.js';

/** Quem já abriu a tarefa, com a primeira e a última vez. */
export interface TaskViewResponse {
  user_id: string;
  name: string;
  avatar_url?: string | null;
  first_viewed_at: Date;
  last_viewed_at: Date;
}

/**
 * Visualizações da tarefa — o "Visto por" do painel.
 *
 * Um registro por (tarefa, pessoa): a primeira abertura grava as duas datas e
 * as seguintes só atualizam a última. Abrir o painel não altera a tarefa.
 */
@Injectable()
export class TaskViewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pages: TaskPagesService,
  ) {}

  /** `POST /tasks/:id/view` — idempotente por (tarefa, pessoa). */
  async register(
    user: AuthUser,
    taskId: string,
  ): Promise<{
    task_id: string;
    first_viewed_at: Date;
    last_viewed_at: Date;
  }> {
    const tarefa = await this.loadTask(user, taskId);
    const agora = new Date();

    const visualizacao = await this.prisma.taskView.upsert({
      where: { taskId_userId: { taskId: tarefa.id, userId: user.userId } },
      update: { lastViewedAt: agora },
      create: {
        taskId: tarefa.id,
        userId: user.userId,
        firstViewedAt: agora,
        lastViewedAt: agora,
      },
      select: { firstViewedAt: true, lastViewedAt: true },
    });

    return {
      task_id: tarefa.id,
      first_viewed_at: visualizacao.firstViewedAt,
      last_viewed_at: visualizacao.lastViewedAt,
    };
  }

  /** Quem já abriu a tarefa, da visualização mais recente para a mais antiga. */
  async list(user: AuthUser, taskId: string): Promise<TaskViewResponse[]> {
    const tarefa = await this.loadTask(user, taskId);

    const visualizacoes = await this.prisma.taskView.findMany({
      where: { taskId: tarefa.id },
      orderBy: { lastViewedAt: 'desc' },
      select: {
        firstViewedAt: true,
        lastViewedAt: true,
        user: { select: { id: true, name: true, avatarUpdatedAt: true } },
      },
    });

    return visualizacoes.map((visualizacao) => ({
      user_id: visualizacao.user.id,
      name: visualizacao.user.name,
      avatar_url: buildUserAvatarUrl(
        visualizacao.user.id,
        (visualizacao.user as { avatarUpdatedAt?: Date | null })
          .avatarUpdatedAt,
      ),
      first_viewed_at: visualizacao.firstViewedAt,
      last_viewed_at: visualizacao.lastViewedAt,
    }));
  }

  // ------------------------------------------------------------------ interno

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
}
