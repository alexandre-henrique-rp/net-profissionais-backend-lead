import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateTaskSubtaskDto,
  ReorderTaskSubtasksDto,
  UpdateTaskSubtaskDto,
} from './dto/task-subtask.dto.js';
import { TaskDetailService } from './task-detail.service.js';
import { TASK_ERROR_CODES } from './task-errors.js';
import { isUuid } from './task-ids.js';

/** Subtarefa como o painel a exibe. */
export interface TaskSubtaskResponse {
  id: string;
  task_id: string;
  title: string;
  completed: boolean;
  position: number;
}

const SUBTASK_SELECT = {
  id: true,
  taskId: true,
  title: true,
  completed: true,
  position: true,
} as const;

interface Subtarefa {
  id: string;
  taskId: string;
  title: string;
  completed: boolean;
  position: number;
}

/**
 * Subtarefas da tarefa — o checklist reordenável que alimenta a barra de
 * progresso do card e do painel.
 *
 * A reordenação é um único pedido, em transação, e recusa uma lista que não
 * bate com as subtarefas atuais: é o que protege contra um arrasto feito com a
 * tela desatualizada.
 */
@Injectable()
export class TaskSubtasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly detail: TaskDetailService,
  ) {}

  /** `POST /tasks/:id/subtasks` — a subtarefa nova entra no fim da lista. */
  async create(
    user: AuthUser,
    taskId: string,
    dto: CreateTaskSubtaskDto,
  ): Promise<TaskSubtaskResponse> {
    const tarefa = await this.detail.assertCanEditTask(user, taskId);

    const { _max } = await this.prisma.taskSubtask.aggregate({
      where: { taskId: tarefa.id },
      _max: { position: true },
    });

    const criada = await this.prisma.taskSubtask.create({
      data: {
        taskId: tarefa.id,
        title: dto.title,
        position: (_max.position ?? -1) + 1,
      },
      select: SUBTASK_SELECT,
    });

    return toSubtaskResponse(criada);
  }

  /** `PATCH /tasks/:id/subtasks/:subtaskId` — renomear e concluir. */
  async update(
    user: AuthUser,
    taskId: string,
    subtaskId: string,
    dto: UpdateTaskSubtaskDto,
  ): Promise<TaskSubtaskResponse> {
    const tarefa = await this.detail.assertCanEditTask(user, taskId);
    const subtarefa = await this.findSubtask(tarefa.id, subtaskId);

    const atualizada = await this.prisma.taskSubtask.update({
      where: { id: subtarefa.id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.completed !== undefined ? { completed: dto.completed } : {}),
      },
      select: SUBTASK_SELECT,
    });

    return toSubtaskResponse(atualizada);
  }

  /** `PATCH /tasks/:id/subtasks/reorder` — a nova ordem, num pedido só. */
  async reorder(
    user: AuthUser,
    taskId: string,
    dto: ReorderTaskSubtasksDto,
  ): Promise<TaskSubtaskResponse[]> {
    const tarefa = await this.detail.assertCanEditTask(user, taskId);

    const atuais = await this.prisma.taskSubtask.findMany({
      where: { taskId: tarefa.id },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });

    const idsAtuais = new Set(atuais.map((subtarefa) => subtarefa.id));
    const enviada = dto.ordered_ids;
    const bate =
      enviada.length === idsAtuais.size &&
      enviada.every((id) => idsAtuais.has(id));

    if (!bate) {
      throw new BusinessException(
        422,
        TASK_ERROR_CODES.subtaskOrderMismatch,
        'A lista de subtarefas mudou. Recarregue a tarefa e tente de novo.',
        { expected: idsAtuais.size, received: enviada.length },
      );
    }

    await this.prisma.$transaction(async (tx) => {
      for (const [index, id] of enviada.entries()) {
        await tx.taskSubtask.update({
          where: { id },
          data: { position: index },
        });
      }
    });

    return this.list(tarefa.id);
  }

  /** `DELETE /tasks/:id/subtasks/:subtaskId` — as restantes são renumeradas. */
  async remove(
    user: AuthUser,
    taskId: string,
    subtaskId: string,
  ): Promise<{ deleted: true; id: string }> {
    const tarefa = await this.detail.assertCanEditTask(user, taskId);
    const subtarefa = await this.findSubtask(tarefa.id, subtaskId);

    await this.prisma.$transaction(async (tx) => {
      await tx.taskSubtask.delete({ where: { id: subtarefa.id } });

      const restantes = await tx.taskSubtask.findMany({
        where: { taskId: tarefa.id },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, position: true },
      });

      for (const [index, item] of restantes.entries()) {
        if (item.position === index) continue;

        await tx.taskSubtask.update({
          where: { id: item.id },
          data: { position: index },
        });
      }
    });

    return { deleted: true, id: subtarefa.id };
  }

  // ------------------------------------------------------------------ interno

  private async list(taskId: string): Promise<TaskSubtaskResponse[]> {
    const subtarefas = await this.prisma.taskSubtask.findMany({
      where: { taskId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: SUBTASK_SELECT,
    });

    return subtarefas.map(toSubtaskResponse);
  }

  private async findSubtask(
    taskId: string,
    subtaskId: string,
  ): Promise<Subtarefa> {
    const subtarefa = isUuid(subtaskId)
      ? await this.prisma.taskSubtask.findFirst({
          where: { id: subtaskId, taskId },
          select: SUBTASK_SELECT,
        })
      : null;

    if (!subtarefa) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.subtaskNotFound,
        'Subtarefa não encontrada nesta tarefa.',
      );
    }

    return subtarefa;
  }
}

/** `TaskSubtask` do Prisma → subtarefa como o painel exibe. */
function toSubtaskResponse(subtarefa: Subtarefa): TaskSubtaskResponse {
  return {
    id: subtarefa.id,
    task_id: subtarefa.taskId,
    title: subtarefa.title,
    completed: subtarefa.completed,
    position: subtarefa.position,
  };
}
