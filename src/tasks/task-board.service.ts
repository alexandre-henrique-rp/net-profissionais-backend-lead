import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { buildUserAvatarUrl } from '../common/avatar.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateTaskDto,
  TaskPriorityValue,
  UpdateTaskDto,
} from './dto/task-board.dto.js';
import { TASK_ERROR_CODES } from './task-errors.js';
import { isUuid } from './task-ids.js';
import { TaskPagesService } from './task-pages.service.js';

/** Prioridade da tarefa — os mesmos quatro níveis do enum do banco. */
export type { TaskPriorityValue };

/** Card do quadro: o que o card mostra e o que a Lista mostra. */
export interface TaskBoardCard {
  id: string;
  column_id: string;
  title: string;
  /** Truncada em 140 caracteres — o texto completo fica no drawer. */
  description: string | null;
  priority: TaskPriorityValue;
  due_at: Date | null;
  completed_at: Date | null;
  position: number;
  assignee: { id: string; name: string; avatar_url?: string | null } | null;
  participants: { id: string; name: string; avatar_url?: string | null }[];
  labels: { id: string; name: string; color_hex: string }[];
  subtasks_total: number;
  subtasks_done: number;
  comments_total: number;
}

export interface TaskBoardColumn {
  id: string;
  name: string;
  position: number;
  color_hex: string | null;
  is_done: boolean;
  tasks: TaskBoardCard[];
}

export interface TaskBoard {
  page: { id: string; name: string; description: string | null };
  columns: TaskBoardColumn[];
}

const CARD_SELECT = {
  id: true,
  columnId: true,
  title: true,
  description: true,
  priority: true,
  dueAt: true,
  completedAt: true,
  position: true,
  assignee: { select: { id: true, name: true, avatarUpdatedAt: true } },
  participants: {
    select: { user: { select: { id: true, name: true, avatarUpdatedAt: true } } },
  },
  labels: {
    select: { label: { select: { id: true, name: true, colorHex: true } } },
  },
} as const;

interface TarefaComRelacoes {
  id: string;
  columnId: string;
  title: string;
  description: string | null;
  priority: TaskPriorityValue;
  dueAt: Date | null;
  completedAt: Date | null;
  position: number;
  assignee: { id: string; name: string; avatarUpdatedAt?: Date | null } | null;
  participants: {
    user: { id: string; name: string; avatarUpdatedAt?: Date | null };
  }[];
  labels: { label: { id: string; name: string; colorHex: string } }[];
}

/**
 * Quadro da página e as tarefas dele.
 *
 * O board é montado com um número fixo de consultas, sem uma por card: colunas,
 * tarefas com responsável, participantes e etiquetas, e três agregações
 * (subtarefas, subtarefas concluídas e comentários).
 */
@Injectable()
export class TaskBoardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pages: TaskPagesService,
  ) {}

  /** `GET /tasks/pages/:id/board` — colunas, tarefas e contadores. */
  async board(user: AuthUser, pageId: string): Promise<TaskBoard> {
    const pagina = await this.pages.assertCanReadPage(user, pageId);

    const [colunas, tarefas] = await Promise.all([
      this.prisma.taskColumn.findMany({
        where: { pageId, deletedAt: null },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.task.findMany({
        where: { pageId, tenantId: user.tenantId, deletedAt: null },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: CARD_SELECT,
      }),
    ]);

    const ids = tarefas.map((tarefa) => tarefa.id);
    const [subtarefas, subtarefasConcluidas, comentarios] = await Promise.all([
      this.prisma.taskSubtask.groupBy({
        by: ['taskId'],
        where: { taskId: { in: ids } },
        _count: { _all: true },
      }),
      this.prisma.taskSubtask.groupBy({
        by: ['taskId'],
        where: { taskId: { in: ids }, completed: true },
        _count: { _all: true },
      }),
      this.prisma.taskComment.groupBy({
        by: ['taskId'],
        where: { taskId: { in: ids } },
        _count: { _all: true },
      }),
    ]);

    const totalPorTarefa = new Map(
      subtarefas.map((grupo) => [grupo.taskId, grupo._count._all]),
    );
    const feitasPorTarefa = new Map(
      subtarefasConcluidas.map((grupo) => [grupo.taskId, grupo._count._all]),
    );
    const comentariosPorTarefa = new Map(
      comentarios.map((grupo) => [grupo.taskId, grupo._count._all]),
    );

    const porColuna = new Map<string, TaskBoardCard[]>();

    for (const tarefa of tarefas) {
      const card = toCard(tarefa, {
        subtasks_total: totalPorTarefa.get(tarefa.id) ?? 0,
        subtasks_done: feitasPorTarefa.get(tarefa.id) ?? 0,
        comments_total: comentariosPorTarefa.get(tarefa.id) ?? 0,
      });
      const lista = porColuna.get(tarefa.columnId);

      if (lista) {
        lista.push(card);
      } else {
        porColuna.set(tarefa.columnId, [card]);
      }
    }

    return {
      page: {
        id: pagina.id,
        name: pagina.name,
        description: pagina.description,
      },
      columns: colunas.map((coluna) => ({
        id: coluna.id,
        name: coluna.name,
        position: coluna.position,
        color_hex: coluna.colorHex,
        is_done: coluna.isDone,
        tasks: porColuna.get(coluna.id) ?? [],
      })),
    };
  }

  /** `POST /tasks/pages/:id/tasks` — criação rápida: sempre no topo da coluna, preservando a ordem manual existente. */
  async createTask(
    user: AuthUser,
    pageId: string,
    dto: CreateTaskDto,
  ): Promise<TaskBoardCard> {
    await this.pages.assertCanReadPage(user, pageId);

    const coluna = isUuid(dto.column_id)
      ? await this.prisma.taskColumn.findFirst({
          where: { id: dto.column_id, pageId, deletedAt: null },
          select: { id: true, isDone: true },
        })
      : null;

    if (!coluna) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.columnNotFound,
        'A coluna não existe nesta página.',
      );
    }

    const tarefa = await this.prisma.$transaction(async (tx) => {
      // Desloca os cards existentes em +1 para manter intacta a ordem relativa
      // que o usuário já organizou na coluna e coloca o novo card no topo (0).
      await tx.task.updateMany({
        where: { columnId: coluna.id, deletedAt: null },
        data: { position: { increment: 1 } },
      });

      return tx.task.create({
        data: {
          tenantId: user.tenantId,
          pageId,
          columnId: coluna.id,
          title: dto.title,
          position: 0,
          priority: 'NORMAL',
          createdById: user.userId,
          completedAt: coluna.isDone ? new Date() : null,
        },
        select: CARD_SELECT,
      });
    });

    return toCard(tarefa, {
      subtasks_total: 0,
      subtasks_done: 0,
      comments_total: 0,
    });
  }

  /**
   * `PATCH /tasks/:id` — move a tarefa de coluna e/ou de posição.
   *
   * As duas colunas envolvidas saem normalizadas (0..n-1) e a tarefa herda o
   * estado de concluído da coluna de destino.
   */
  async moveTask(
    user: AuthUser,
    taskId: string,
    dto: UpdateTaskDto,
  ): Promise<{
    id: string;
    column_id: string;
    position: number;
    completed_at: Date | null;
  }> {
    const tarefa = isUuid(taskId)
      ? await this.prisma.task.findFirst({
          where: {
            id: taskId,
            tenantId: user.tenantId,
            deletedAt: null,
            page: { deletedAt: null },
          },
          select: { id: true, pageId: true, columnId: true, completedAt: true },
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

    const destinoId = dto.column_id ?? tarefa.columnId;
    const destino = isUuid(destinoId)
      ? await this.prisma.taskColumn.findFirst({
          where: { id: destinoId, pageId: tarefa.pageId, deletedAt: null },
          select: { id: true, isDone: true },
        })
      : null;

    if (!destino) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.columnNotFound,
        'A coluna de destino não existe nesta página.',
      );
    }

    const origemId = tarefa.columnId;
    const concluida = destino.isDone
      ? (tarefa.completedAt ?? new Date())
      : null;
    const desejada = dto.position;

    return this.prisma.$transaction(async (tx) => {
      const doDestino = await tx.task.findMany({
        where: { columnId: destino.id, deletedAt: null },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, position: true },
      });

      const semMovida = doDestino.filter((item) => item.id !== tarefa.id);
      const posicao = Math.min(
        Math.max(desejada ?? semMovida.length, 0),
        semMovida.length,
      );

      await tx.task.update({
        where: { id: tarefa.id },
        data: {
          columnId: destino.id,
          position: posicao,
          completedAt: concluida,
        },
      });

      const novaOrdem = [...semMovida];
      novaOrdem.splice(posicao, 0, { id: tarefa.id, position: posicao });

      for (const [index, item] of novaOrdem.entries()) {
        if (item.id === tarefa.id || item.position === index) continue;

        await tx.task.update({
          where: { id: item.id },
          data: { position: index },
        });
      }

      if (origemId !== destino.id) {
        const daOrigem = await tx.task.findMany({
          where: { columnId: origemId, deletedAt: null },
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          select: { id: true, position: true },
        });

        for (const [index, item] of daOrigem.entries()) {
          if (item.position === index) continue;

          await tx.task.update({
            where: { id: item.id },
            data: { position: index },
          });
        }
      }

      return {
        id: tarefa.id,
        column_id: destino.id,
        position: posicao,
        completed_at: concluida,
      };
    });
  }
}

/** `Task` do Prisma + contadores → card do quadro. */
function toCard(
  tarefa: TarefaComRelacoes,
  contadores: {
    subtasks_total: number;
    subtasks_done: number;
    comments_total: number;
  },
): TaskBoardCard {
  return {
    id: tarefa.id,
    column_id: tarefa.columnId,
    title: tarefa.title,
    description: tarefa.description ? tarefa.description.slice(0, 140) : null,
    priority: tarefa.priority,
    due_at: tarefa.dueAt,
    completed_at: tarefa.completedAt,
    position: tarefa.position,
    assignee: tarefa.assignee
      ? {
          id: tarefa.assignee.id,
          name: tarefa.assignee.name,
          avatar_url: buildUserAvatarUrl(
            tarefa.assignee.id,
            tarefa.assignee.avatarUpdatedAt,
          ),
        }
      : null,
    participants: tarefa.participants.map((participante) => ({
      id: participante.user.id,
      name: participante.user.name,
      avatar_url: buildUserAvatarUrl(
        participante.user.id,
        participante.user.avatarUpdatedAt,
      ),
    })),
    labels: tarefa.labels.map((vinculo) => ({
      id: vinculo.label.id,
      name: vinculo.label.name,
      color_hex: vinculo.label.colorHex,
    })),
    ...contadores,
  };
}
