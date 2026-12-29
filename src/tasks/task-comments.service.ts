import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { buildUserAvatarUrl } from '../common/avatar.js';
import type {
  CommentViewItemResponse,
  MarkCommentsViewedDto,
} from '../common/dto/mark-comments-viewed.dto.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateTaskCommentDto,
  UpdateTaskCommentDto,
} from './dto/task-comment.dto.js';
import { TASK_ERROR_CODES } from './task-errors.js';
import { isUuid } from './task-ids.js';
import { TaskPagesService } from './task-pages.service.js';

/** Comentário como o painel exibe. */
export interface TaskCommentResponse {
  id: string;
  task_id: string;
  /** `null` quando quem escreveu já foi excluída da corporação. */
  author_id: string | null;
  /** Nome congelado no momento da escrita. */
  author_name: string;
  author_avatar_url?: string | null;
  content: string;
  created_at: Date;
  updated_at: Date;
  views?: CommentViewItemResponse[];
}

const COMMENT_SELECT = {
  id: true,
  taskId: true,
  userId: true,
  authorName: true,
  content: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { avatarUpdatedAt: true } },
  views: {
    orderBy: [{ viewedAt: 'asc' as const }],
    select: {
      viewedAt: true,
      user: { select: { id: true, name: true, avatarUpdatedAt: true } },
    },
  },
};

interface Comentario {
  id: string;
  taskId: string;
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
}

interface TarefaVinculada {
  id: string;
  pageId: string;
  createdById: string | null;
  assigneeId: string | null;
  participants: { userId: string }[];
}

/**
 * Comentários da tarefa.
 *
 * Escreve quem está **vinculado** à tarefa (responsável, participantes, quem
 * criou) e o Administrador; os demais membros da página leem. Editar e excluir
 * é de quem escreveu ou do Administrador.
 */
@Injectable()
export class TaskCommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pages: TaskPagesService,
  ) {}

  /** Comentários da tarefa, do mais antigo para o mais novo. */
  async list(user: AuthUser, taskId: string): Promise<TaskCommentResponse[]> {
    const tarefa = await this.loadTask(user, taskId);

    const comentarios = await this.prisma.taskComment.findMany({
      where: { taskId: tarefa.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: COMMENT_SELECT,
    });

    return comentarios.map(toCommentResponse);
  }

  /** `POST /tasks/:id/comments`. */
  async create(
    user: AuthUser,
    taskId: string,
    dto: CreateTaskCommentDto,
  ): Promise<TaskCommentResponse> {
    const tarefa = await this.loadTask(user, taskId);
    this.assertCanComment(user, tarefa);

    const criado = await this.prisma.taskComment.create({
      data: {
        taskId: tarefa.id,
        userId: user.userId,
        authorName: await this.authorName(user),
        content: dto.content,
        // Registra automaticamente o autor como visualizador do próprio comentário.
        views: {
          create: {
            userId: user.userId,
          },
        },
      },
      select: COMMENT_SELECT,
    });

    return toCommentResponse(criado);
  }

  /** `POST /tasks/:id/comments/views` — registra em lote quais comentários o usuário visualizou. */
  async markViewed(
    user: AuthUser,
    taskId: string,
    dto: MarkCommentsViewedDto,
  ): Promise<{ comment_id: string; views: CommentViewItemResponse[] }[]> {
    const tarefa = await this.loadTask(user, taskId);
    const unicos = [...new Set(dto.comment_ids.filter(isUuid))];

    if (unicos.length === 0) return [];

    const validos = await this.prisma.taskComment.findMany({
      where: { taskId: tarefa.id, id: { in: unicos } },
      select: { id: true },
    });

    if (validos.length === 0) return [];

    const agora = new Date();
    await this.prisma.taskCommentView.createMany({
      data: validos.map((comentario) => ({
        commentId: comentario.id,
        userId: user.userId,
        viewedAt: agora,
      })),
      skipDuplicates: true,
    });

    const atualizados = await this.prisma.taskComment.findMany({
      where: { taskId: tarefa.id, id: { in: validos.map((c) => c.id) } },
      select: COMMENT_SELECT,
    });

    return atualizados.map((comentario) => {
      const response = toCommentResponse(comentario);
      return {
        comment_id: response.id,
        views: response.views ?? [],
      };
    });
  }

  /** `PATCH /tasks/:id/comments/:commentId` — autor ou Administrador. */
  async update(
    user: AuthUser,
    taskId: string,
    commentId: string,
    dto: UpdateTaskCommentDto,
  ): Promise<TaskCommentResponse> {
    const tarefa = await this.loadTask(user, taskId);
    const comentario = await this.findComment(tarefa.id, commentId);
    this.assertAuthorOrAdmin(user, comentario);

    const atualizado = await this.prisma.taskComment.update({
      where: { id: comentario.id },
      data: { content: dto.content ?? comentario.content },
      select: COMMENT_SELECT,
    });

    return toCommentResponse(atualizado);
  }

  /** `DELETE /tasks/:id/comments/:commentId` — autor ou Administrador. */
  async remove(
    user: AuthUser,
    taskId: string,
    commentId: string,
  ): Promise<{ deleted: true; id: string }> {
    const tarefa = await this.loadTask(user, taskId);
    const comentario = await this.findComment(tarefa.id, commentId);
    this.assertAuthorOrAdmin(user, comentario);

    await this.prisma.taskComment.delete({ where: { id: comentario.id } });

    return { deleted: true, id: comentario.id };
  }

  // ------------------------------------------------------------------ interno

  private async loadTask(
    user: AuthUser,
    taskId: string,
  ): Promise<TarefaVinculada> {
    const tarefa = isUuid(taskId)
      ? await this.prisma.task.findFirst({
          where: {
            id: taskId,
            tenantId: user.tenantId,
            deletedAt: null,
            page: { deletedAt: null },
          },
          select: {
            id: true,
            pageId: true,
            createdById: true,
            assigneeId: true,
            participants: { select: { userId: true } },
          },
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

  private async findComment(
    taskId: string,
    commentId: string,
  ): Promise<Comentario> {
    const comentario = isUuid(commentId)
      ? await this.prisma.taskComment.findFirst({
          where: { id: commentId, taskId },
          select: COMMENT_SELECT,
        })
      : null;

    if (!comentario) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.commentNotFound,
        'Comentário não encontrado nesta tarefa.',
      );
    }

    return comentario;
  }

  private assertCanComment(user: AuthUser, tarefa: TarefaVinculada): void {
    if (user.operationalRole === 'ADMIN') return;

    const vinculado =
      tarefa.createdById === user.userId ||
      tarefa.assigneeId === user.userId ||
      tarefa.participants.some(
        (participante) => participante.userId === user.userId,
      );

    if (!vinculado) {
      throw new BusinessException(
        403,
        TASK_ERROR_CODES.forbidden,
        'Só quem está vinculado à tarefa (responsável, participantes ou quem criou) pode comentar.',
      );
    }
  }

  private assertAuthorOrAdmin(user: AuthUser, comentario: Comentario): void {
    if (user.operationalRole === 'ADMIN' || comentario.userId === user.userId) {
      return;
    }

    throw new BusinessException(
      403,
      TASK_ERROR_CODES.forbidden,
      'Só quem escreveu o comentário ou o Administrador pode alterá-lo.',
    );
  }

  private async authorName(user: AuthUser): Promise<string> {
    const autor = await this.prisma.user.findFirst({
      where: { id: user.userId, tenantId: user.tenantId },
      select: { name: true },
    });

    return autor?.name ?? 'Pessoa removida';
  }
}

/** Monta a lista de visualizações incluindo o autor em comentários legados sem registro. */
export function buildCommentViews(comentario: {
  userId: string | null;
  authorName: string;
  createdAt: Date;
  user?: { avatarUpdatedAt?: Date | null } | null;
  views?: {
    viewedAt: Date;
    user: { id: string; name: string; avatarUpdatedAt?: Date | null };
  }[];
}): CommentViewItemResponse[] {
  const rawViews = Array.isArray(comentario.views) ? comentario.views : [];
  const lista: CommentViewItemResponse[] = rawViews.map((view) => ({
    user_id: view.user.id,
    name: view.user.name,
    avatar_url: buildUserAvatarUrl(view.user.id, view.user.avatarUpdatedAt),
    viewed_at: view.viewedAt,
  }));

  // Comentário criado antes da tabela de views: exibe o autor com a data de criação.
  if (
    comentario.userId &&
    !lista.some((item) => item.user_id === comentario.userId)
  ) {
    lista.unshift({
      user_id: comentario.userId,
      name: comentario.authorName,
      avatar_url: buildUserAvatarUrl(
        comentario.userId,
        comentario.user?.avatarUpdatedAt,
      ),
      viewed_at: comentario.createdAt,
    });
  }

  return lista;
}

/** `TaskComment` do Prisma → comentário como o painel exibe. */
function toCommentResponse(comentario: Comentario): TaskCommentResponse {
  return {
    id: comentario.id,
    task_id: comentario.taskId,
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
  };
}
