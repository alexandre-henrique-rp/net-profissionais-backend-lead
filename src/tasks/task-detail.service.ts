import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { buildUserAvatarUrl } from '../common/avatar.js';
import type { CommentViewItemResponse } from '../common/dto/mark-comments-viewed.dto.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { TaskPriorityValue, UpdateTaskDto } from './dto/task-board.dto.js';
import type { LinkTaskLabelDto } from './dto/task-label.dto.js';
import type { AddTaskParticipantDto } from './dto/task-participant.dto.js';
import { TaskBoardService } from './task-board.service.js';
import { buildCommentViews } from './task-comments.service.js';
import { TASK_ERROR_CODES } from './task-errors.js';
import { isUuid } from './task-ids.js';
import { TaskPagesService } from './task-pages.service.js';

/** Subtarefa como o painel a exibe. */
export interface TaskDetailSubtask {
  id: string;
  title: string;
  completed: boolean;
  position: number;
}

/** Comentário como o painel a exibe. */
export interface TaskDetailComment {
  id: string;
  author_id: string | null;
  author_name: string;
  author_avatar_url?: string | null;
  content: string;
  created_at: Date;
  updated_at: Date;
  views?: CommentViewItemResponse[];
}

/** Quem já abriu a tarefa, com a primeira e a última vez. */
export interface TaskDetailView {
  user_id: string;
  name: string;
  avatar_url?: string | null;
  first_viewed_at: Date;
  last_viewed_at: Date;
}

/** Arquivo anexado à tarefa (metadados sem conteúdo binário). */
export interface TaskDetailAttachment {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  author_id: string | null;
  author_name: string;
  created_at: Date;
}

/** Tarefa completa: o que o painel mostra. */
export interface TaskDetail {
  id: string;
  page_id: string;
  column_id: string;
  title: string;
  description: string | null;
  priority: TaskPriorityValue;
  due_at: Date | null;
  completed_at: Date | null;
  position: number;
  created_at: Date;
  created_by: { id: string; name: string; avatar_url?: string | null } | null;
  assignee: { id: string; name: string; avatar_url?: string | null } | null;
  participants: { id: string; name: string; avatar_url?: string | null }[];
  labels: { id: string; name: string; color_hex: string }[];
  subtasks: TaskDetailSubtask[];
  subtasks_total: number;
  subtasks_done: number;
  comments: TaskDetailComment[];
  views: TaskDetailView[];
  attachments: TaskDetailAttachment[];
}

const DETAIL_SELECT = {
  id: true,
  pageId: true,
  columnId: true,
  title: true,
  description: true,
  priority: true,
  dueAt: true,
  completedAt: true,
  position: true,
  createdAt: true,
  createdById: true,
  createdBy: { select: { id: true, name: true, avatarUpdatedAt: true } },
  assignee: { select: { id: true, name: true, avatarUpdatedAt: true } },
  participants: {
    select: { user: { select: { id: true, name: true, avatarUpdatedAt: true } } },
  },
  labels: {
    select: { label: { select: { id: true, name: true, colorHex: true } } },
  },
} as const;

interface TarefaDetalhe {
  id: string;
  pageId: string;
  columnId: string;
  title: string;
  description: string | null;
  priority: TaskPriorityValue;
  dueAt: Date | null;
  completedAt: Date | null;
  position: number;
  createdAt: Date;
  createdById: string | null;
  createdBy: { id: string; name: string; avatarUpdatedAt?: Date | null } | null;
  assignee: { id: string; name: string; avatarUpdatedAt?: Date | null } | null;
  participants: {
    user: { id: string; name: string; avatarUpdatedAt?: Date | null };
  }[];
  labels: { label: { id: string; name: string; colorHex: string } }[];
}

/**
 * Painel da tarefa: a tarefa completa, a edição dos campos, os participantes,
 * as etiquetas da tarefa e a exclusão.
 *
 * Mover continua no `TaskBoardService`; aqui só os campos. Responsável e
 * participante precisam ser membros da página — quem não é membro não consegue
 * abrir a página para ver a tarefa.
 */
@Injectable()
export class TaskDetailService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pages: TaskPagesService,
    private readonly board: TaskBoardService,
  ) {}

  /** `GET /tasks/:id` — a tarefa completa, com subtarefas, comentários e quem já viu. */
  async get(user: AuthUser, taskId: string): Promise<TaskDetail> {
    const tarefa = await this.loadTask(user, taskId);

    const [subtarefas, comentarios, visualizacoes, anexos] = await Promise.all([
      this.prisma.taskSubtask.findMany({
        where: { taskId: tarefa.id },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, title: true, completed: true, position: true },
      }),
      this.prisma.taskComment.findMany({
        where: { taskId: tarefa.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          userId: true,
          authorName: true,
          content: true,
          createdAt: true,
          updatedAt: true,
          user: { select: { avatarUpdatedAt: true } },
          views: {
            orderBy: [{ viewedAt: 'asc' }],
            select: {
              viewedAt: true,
              user: { select: { id: true, name: true, avatarUpdatedAt: true } },
            },
          },
        },
      }),
      this.prisma.taskView.findMany({
        where: { taskId: tarefa.id },
        orderBy: { lastViewedAt: 'desc' },
        select: {
          firstViewedAt: true,
          lastViewedAt: true,
          user: { select: { id: true, name: true, avatarUpdatedAt: true } },
        },
      }),
      this.prisma.taskAttachment.findMany({
        where: { taskId: tarefa.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          fileName: true,
          mimeType: true,
          sizeBytes: true,
          userId: true,
          authorName: true,
          createdAt: true,
        },
      }),
    ]);

    return toDetail(tarefa, subtarefas, comentarios, visualizacoes, anexos);
  }

  /** `PATCH /tasks/:id` — campos do painel e/ou mover. */
  async update(
    user: AuthUser,
    taskId: string,
    dto: UpdateTaskDto,
  ): Promise<TaskDetail> {
    const tarefa = await this.loadTask(user, taskId);

    if (dto.column_id !== undefined || dto.position !== undefined) {
      await this.board.moveTask(user, taskId, {
        column_id: dto.column_id,
        position: dto.position,
      });
    }

    const dados: Record<string, unknown> = {};

    if (dto.completed !== undefined && dto.column_id === undefined) {
      const colunas = await this.prisma.taskColumn.findMany({
        where: { pageId: tarefa.pageId, deletedAt: null },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, isDone: true },
      });
      const colunaConcluida = colunas.find((coluna) => coluna.isDone);
      const primeiraAberta = colunas.find((coluna) => !coluna.isDone);

      if (dto.completed) {
        if (colunaConcluida && tarefa.columnId !== colunaConcluida.id) {
          await this.board.moveTask(user, taskId, {
            column_id: colunaConcluida.id,
            position: 0,
          });
        } else {
          dados.completedAt = tarefa.completedAt ?? new Date();
        }
      } else {
        const estaEmConcluida = colunas.some(
          (coluna) => coluna.id === tarefa.columnId && coluna.isDone,
        );

        if (estaEmConcluida && primeiraAberta) {
          await this.board.moveTask(user, taskId, {
            column_id: primeiraAberta.id,
            position: 0,
          });
        } else {
          dados.completedAt = null;
        }
      }
    }

    if (dto.title !== undefined) dados.title = dto.title;
    if (dto.description !== undefined) {
      dados.description = dto.description ? dto.description : null;
    }
    if (dto.priority !== undefined) dados.priority = dto.priority;
    if (dto.due_at !== undefined) {
      dados.dueAt = dto.due_at ? new Date(dto.due_at) : null;
    }
    if (dto.assignee_id !== undefined) {
      if (dto.assignee_id === null) {
        dados.assigneeId = null;
      } else {
        await this.assertPageMembers(user.tenantId, tarefa.pageId, [
          dto.assignee_id,
        ]);
        dados.assigneeId = dto.assignee_id;
      }
    }

    if (Object.keys(dados).length > 0) {
      await this.prisma.task.update({ where: { id: tarefa.id }, data: dados });
    }

    return this.get(user, taskId);
  }

  /** `DELETE /tasks/:id` — só quem criou ou o Administrador. */
  async remove(
    user: AuthUser,
    taskId: string,
  ): Promise<{ deleted: true; id: string }> {
    const tarefa = await this.loadTask(user, taskId);
    this.assertCanDelete(user, tarefa);

    // Exclusão lógica: o item some das leituras e o "Desfazer" devolve tudo.
    await this.prisma.task.update({
      where: { id: tarefa.id },
      data: { deletedAt: new Date() },
    });

    return { deleted: true, id: tarefa.id };
  }

  /** `POST /tasks/:id/restore` — desfaz a exclusão; a mesma permissão. */
  async restore(user: AuthUser, taskId: string): Promise<TaskDetail> {
    const tarefa = await this.loadDeletedTask(user, taskId);
    this.assertCanDelete(user, tarefa);

    await this.prisma.task.update({
      where: { id: tarefa.id },
      data: { deletedAt: null },
    });

    return this.get(user, taskId);
  }

  /** `POST /tasks/:id/participants` — idempotente. */
  async addParticipant(
    user: AuthUser,
    taskId: string,
    dto: AddTaskParticipantDto,
  ): Promise<{ id: string; name: string }[]> {
    const tarefa = await this.loadTask(user, taskId);
    await this.assertPageMembers(user.tenantId, tarefa.pageId, [dto.user_id]);

    await this.prisma.taskParticipant.createMany({
      data: [{ taskId: tarefa.id, userId: dto.user_id }],
      skipDuplicates: true,
    });

    return this.participants(tarefa.id);
  }

  /** `DELETE /tasks/:id/participants/:userId`. */
  async removeParticipant(
    user: AuthUser,
    taskId: string,
    userId: string,
  ): Promise<{ deleted: true; task_id: string; user_id: string }> {
    const tarefa = await this.loadTask(user, taskId);

    const removidos = await this.prisma.taskParticipant.deleteMany({
      where: { taskId: tarefa.id, userId },
    });

    if (removidos.count === 0) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.participantNotFound,
        'Esta pessoa não é participante desta tarefa.',
      );
    }

    return { deleted: true, task_id: tarefa.id, user_id: userId };
  }

  /** `POST /tasks/:id/labels` — vincula uma etiqueta da página. */
  async linkLabel(
    user: AuthUser,
    taskId: string,
    dto: LinkTaskLabelDto,
  ): Promise<{ id: string; name: string; color_hex: string }[]> {
    const tarefa = await this.loadTask(user, taskId);

    const etiqueta = isUuid(dto.label_id)
      ? await this.prisma.taskLabel.findFirst({
          where: { id: dto.label_id, pageId: tarefa.pageId },
          select: { id: true },
        })
      : null;

    if (!etiqueta) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.labelNotFound,
        'A etiqueta não existe nesta página.',
      );
    }

    await this.prisma.taskLabelLink.createMany({
      data: [{ taskId: tarefa.id, labelId: etiqueta.id }],
      skipDuplicates: true,
    });

    return this.labels(tarefa.id);
  }

  /** `DELETE /tasks/:id/labels/:labelId`. */
  async unlinkLabel(
    user: AuthUser,
    taskId: string,
    labelId: string,
  ): Promise<{ deleted: true; task_id: string; label_id: string }> {
    const tarefa = await this.loadTask(user, taskId);

    const removidos = await this.prisma.taskLabelLink.deleteMany({
      where: { taskId: tarefa.id, labelId },
    });

    if (removidos.count === 0) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.labelNotFound,
        'Esta etiqueta não está na tarefa.',
      );
    }

    return { deleted: true, task_id: tarefa.id, label_id: labelId };
  }

  // ------------------------------------------------------------------ interno

  /**
   * Tarefa que a pessoa pode mexer: existe na corporação e a página é dela.
   *
   * É o que os outros serviços do módulo (subtarefas) usam antes de escrever.
   */
  async assertCanEditTask(
    user: AuthUser,
    taskId: string,
  ): Promise<{ id: string; pageId: string }> {
    const tarefa = await this.loadTask(user, taskId);

    return { id: tarefa.id, pageId: tarefa.pageId };
  }

  private async loadTask(
    user: AuthUser,
    taskId: string,
  ): Promise<TarefaDetalhe> {
    const tarefa = isUuid(taskId)
      ? await this.prisma.task.findFirst({
          where: {
            id: taskId,
            tenantId: user.tenantId,
            deletedAt: null,
            page: { deletedAt: null },
          },
          select: DETAIL_SELECT,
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

  /** Tarefa já excluída — só o "Desfazer" chega aqui. */
  private async loadDeletedTask(
    user: AuthUser,
    taskId: string,
  ): Promise<TarefaDetalhe> {
    const tarefa = isUuid(taskId)
      ? await this.prisma.task.findFirst({
          where: {
            id: taskId,
            tenantId: user.tenantId,
            deletedAt: { not: null },
          },
          select: DETAIL_SELECT,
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

  /** Excluir e restaurar são de quem criou a tarefa ou do Administrador. */
  private assertCanDelete(user: AuthUser, tarefa: TarefaDetalhe): void {
    if (
      user.operationalRole !== 'ADMIN' &&
      tarefa.createdById !== user.userId
    ) {
      throw new BusinessException(
        403,
        TASK_ERROR_CODES.forbidden,
        'Só quem criou a tarefa ou o Administrador pode excluí-la.',
      );
    }
  }

  private async participants(
    taskId: string,
  ): Promise<{ id: string; name: string }[]> {
    const participantes = await this.prisma.taskParticipant.findMany({
      where: { taskId },
      orderBy: { createdAt: 'asc' },
      select: { user: { select: { id: true, name: true } } },
    });

    return participantes.map((participante) => participante.user);
  }

  private async labels(
    taskId: string,
  ): Promise<{ id: string; name: string; color_hex: string }[]> {
    const vinculos = await this.prisma.taskLabelLink.findMany({
      where: { taskId },
      orderBy: { id: 'asc' },
      select: { label: { select: { id: true, name: true, colorHex: true } } },
    });

    return vinculos.map((vinculo) => ({
      id: vinculo.label.id,
      name: vinculo.label.name,
      color_hex: vinculo.label.colorHex,
    }));
  }

  /**
   * Só entra como responsável ou participante quem é usuário ativo da
   * corporação **e** membro da página (ou Administrador).
   */
  private async assertPageMembers(
    tenantId: string,
    pageId: string,
    userIds: string[],
  ): Promise<void> {
    const unicos = [...new Set(userIds)];
    const [usuarios, membros] = await Promise.all([
      this.prisma.user.findMany({
        where: { tenantId, id: { in: unicos } },
        select: { id: true, status: true, operationalRole: true },
      }),
      this.prisma.taskPageMember.findMany({
        where: { pageId, userId: { in: unicos } },
        select: { userId: true },
      }),
    ]);

    const porId = new Map(usuarios.map((usuario) => [usuario.id, usuario]));
    const ehMembro = new Set(membros.map((membro) => membro.userId));

    const invalidos = unicos.filter((id) => {
      const usuario = porId.get(id);

      if (!usuario || usuario.status !== 'ACTIVE') return true;

      return usuario.operationalRole !== 'ADMIN' && !ehMembro.has(id);
    });

    if (invalidos.length > 0) {
      throw new BusinessException(
        422,
        TASK_ERROR_CODES.invalidUsers,
        'Só membros ativos desta página podem ser responsáveis ou participantes.',
        { user_ids: invalidos },
      );
    }
  }
}

/** `Task` do Prisma + subtarefas, comentários e visualizações → tarefa como o painel exibe. */
function toDetail(
  tarefa: TarefaDetalhe,
  subtarefas: TaskDetailSubtask[],
  comentarios: {
    id: string;
    userId: string | null;
    authorName: string;
    content: string;
    createdAt: Date;
    updatedAt: Date;
    user?: { avatarUpdatedAt?: Date | null } | null;
    views?: {
      viewedAt: Date;
      user: { id: string; name: string; avatarUpdatedAt?: Date | null };
    }[];
  }[],
  visualizacoes: {
    firstViewedAt: Date;
    lastViewedAt: Date;
    user: { id: string; name: string; avatarUpdatedAt?: Date | null };
  }[],
  anexos: {
    id: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    userId: string | null;
    authorName: string;
    createdAt: Date;
  }[],
): TaskDetail {
  return {
    id: tarefa.id,
    page_id: tarefa.pageId,
    column_id: tarefa.columnId,
    title: tarefa.title,
    description: tarefa.description,
    priority: tarefa.priority,
    due_at: tarefa.dueAt,
    completed_at: tarefa.completedAt,
    position: tarefa.position,
    created_at: tarefa.createdAt,
    created_by: tarefa.createdBy
      ? {
          id: tarefa.createdBy.id,
          name: tarefa.createdBy.name,
          avatar_url: buildUserAvatarUrl(
            tarefa.createdBy.id,
            tarefa.createdBy.avatarUpdatedAt,
          ),
        }
      : null,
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
    subtasks: subtarefas,
    subtasks_total: subtarefas.length,
    subtasks_done: subtarefas.filter((subtarefa) => subtarefa.completed).length,
    comments: comentarios.map((comentario) => ({
      id: comentario.id,
      author_id: comentario.userId,
      author_name: comentario.authorName,
      author_avatar_url: comentario.userId
        ? buildUserAvatarUrl(
            comentario.userId,
            comentario.user?.avatarUpdatedAt,
          )
        : null,
      content: comentario.content,
      created_at: comentario.createdAt,
      updated_at: comentario.updatedAt,
      views: buildCommentViews(comentario),
    })),
    views: visualizacoes.map((visualizacao) => ({
      user_id: visualizacao.user.id,
      name: visualizacao.user.name,
      avatar_url: buildUserAvatarUrl(
        visualizacao.user.id,
        visualizacao.user.avatarUpdatedAt,
      ),
      first_viewed_at: visualizacao.firstViewedAt,
      last_viewed_at: visualizacao.lastViewedAt,
    })),
    attachments: anexos.map((anexo) => ({
      id: anexo.id,
      file_name: anexo.fileName,
      mime_type: anexo.mimeType,
      size_bytes: anexo.sizeBytes,
      author_id: anexo.userId,
      author_name: anexo.authorName,
      created_at: anexo.createdAt,
    })),
  };
}
