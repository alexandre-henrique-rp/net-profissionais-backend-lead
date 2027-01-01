import { extname } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { buildUserAvatarUrl } from '../common/avatar.js';
import type {
  CommentViewItemResponse,
  MarkCommentsViewedDto,
} from '../common/dto/mark-comments-viewed.dto.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeEventsService } from '../realtime/realtime-events.service.js';
import { buildCommentViews } from '../tasks/task-comments.service.js';
import type { AgendaScopeValue } from './dto/agenda-event.dto.js';
import type {
  CreateAgendaCommentDto,
  CreateAgendaSubtaskDto,
  UpdateAgendaCommentDto,
  UpdateAgendaSubtaskDto,
} from './dto/agenda-event-extras.dto.js';

/** Tamanho máximo por anexo da agenda (10 MB). */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** Limite de anexos por evento para manter o armazenamento previsível. */
export const MAX_ATTACHMENTS_PER_EVENT = 20;

export const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.txt',
  '.csv',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.zip',
  '.odt',
  '.ods',
]);

export const ALLOWED_ATTACHMENT_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
  'application/x-zip-compressed',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/octet-stream',
]);

/** Formato mínimo do arquivo recebido via Multer (`FileInterceptor`). */
export interface UploadedAgendaFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface AgendaSubtaskResponse {
  id: string;
  title: string;
  completed: boolean;
  position: number;
  created_at: Date;
}

export interface AgendaCommentResponse {
  id: string;
  content: string;
  author_id: string | null;
  author_name: string;
  author_avatar_url?: string | null;
  created_at: Date;
  updated_at: Date;
  views?: CommentViewItemResponse[];
}

export interface AgendaAttachmentResponse {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  author_id: string | null;
  author_name: string;
  created_at: Date;
}

export interface AgendaEventDetailsResponse {
  event: {
    description: string | null;
    location: string | null;
    video_url: string | null;
  };
  subtasks: AgendaSubtaskResponse[];
  comments: AgendaCommentResponse[];
  attachments: AgendaAttachmentResponse[];
}

export interface AgendaAttachmentDownload {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  buffer: Buffer;
}

export const AGENDA_EXTRAS_ERROR_CODES = {
  eventNotFound: 'EVENT_NOT_FOUND',
  forbidden: 'FORBIDDEN',
  subtaskNotFound: 'SUBTASK_NOT_FOUND',
  commentNotFound: 'COMMENT_NOT_FOUND',
  attachmentNotFound: 'ATTACHMENT_NOT_FOUND',
  invalidAttachment: 'INVALID_ATTACHMENT',
  attachmentTooLarge: 'ATTACHMENT_TOO_LARGE',
  attachmentTypeNotAllowed: 'ATTACHMENT_TYPE_NOT_ALLOWED',
  attachmentLimitReached: 'ATTACHMENT_LIMIT_REACHED',
} as const;

interface LoadedAgendaEvent {
  id: string;
  ownerUserId: string;
  scope?: AgendaScopeValue;
  participants: { userId: string }[];
}

/**
 * Gerencia subtarefas, comentários e arquivos anexados aos eventos da agenda.
 */
@Injectable()
export class AgendaExtrasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeEventsService,
  ) {}

  /** `GET /agenda/:id/details` — metadados do evento, subtarefas, comentários e anexos em uma consulta. */
  async getDetails(
    user: AuthUser,
    eventId: string,
  ): Promise<AgendaEventDetailsResponse> {
    const evento = await this.prisma.agendaEvent.findFirst({
      where: { id: eventId, tenantId: user.tenantId, deletedAt: null },
      select: {
        id: true,
        ownerUserId: true,
        scope: true,
        description: true,
        location: true,
        videoUrl: true,
        subtasks: {
          select: {
            id: true,
            title: true,
            completed: true,
            position: true,
            createdAt: true,
          },
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        },
        comments: {
          select: {
            id: true,
            content: true,
            userId: true,
            authorName: true,
            createdAt: true,
            updatedAt: true,
            user: { select: { avatarUpdatedAt: true } },
            views: {
              orderBy: [{ viewedAt: 'asc' }],
              select: {
                viewedAt: true,
                user: {
                  select: { id: true, name: true, avatarUpdatedAt: true },
                },
              },
            },
          },
          orderBy: [{ createdAt: 'asc' }],
        },
        attachments: {
          // Nunca carrega os bytes na listagem para manter a resposta leve.
          select: {
            id: true,
            fileName: true,
            mimeType: true,
            sizeBytes: true,
            userId: true,
            authorName: true,
            createdAt: true,
          },
          orderBy: [{ createdAt: 'asc' }],
        },
      },
    });

    if (!evento) {
      throw new BusinessException(
        404,
        AGENDA_EXTRAS_ERROR_CODES.eventNotFound,
        'Evento não encontrado na agenda.',
      );
    }

    this.assertCanView(user, evento);

    return {
      event: {
        description: evento.description,
        location: evento.location,
        video_url: evento.videoUrl,
      },
      subtasks: evento.subtasks.map(toSubtaskResponse),
      comments: evento.comments.map(toCommentResponse),
      attachments: evento.attachments.map(toAttachmentResponse),
    };
  }

  /** `POST /agenda/:id/subtasks` — cria uma subtarefa (dono, participante ou Admin). */
  async createSubtask(
    user: AuthUser,
    eventId: string,
    dto: CreateAgendaSubtaskDto,
  ): Promise<AgendaSubtaskResponse> {
    const evento = await this.loadEvent(user.tenantId, eventId);
    this.assertCanCollaborate(user, evento);

    const ultima = await this.prisma.agendaEventSubtask.findFirst({
      where: { eventId },
      orderBy: { position: 'desc' },
      select: { position: true },
    });

    const criada = await this.prisma.agendaEventSubtask.create({
      data: {
        eventId,
        title: dto.title,
        position: (ultima?.position ?? -1) + 1,
      },
    });

    this.emitChanged(
      user.tenantId,
      eventId,
      evento.scope ?? 'GENERAL',
      evento.ownerUserId,
    );
    return toSubtaskResponse(criada);
  }

  /** `PATCH /agenda/:id/subtasks/:subtaskId` — edita título ou conclusão da subtarefa. */
  async updateSubtask(
    user: AuthUser,
    eventId: string,
    subtaskId: string,
    dto: UpdateAgendaSubtaskDto,
  ): Promise<AgendaSubtaskResponse> {
    const evento = await this.loadEvent(user.tenantId, eventId);
    this.assertCanCollaborate(user, evento);

    const existente = await this.prisma.agendaEventSubtask.findFirst({
      where: { id: subtaskId, eventId },
      select: { id: true },
    });

    if (!existente) {
      throw new BusinessException(
        404,
        AGENDA_EXTRAS_ERROR_CODES.subtaskNotFound,
        'Subtarefa não encontrada neste agendamento.',
      );
    }

    const atualizada = await this.prisma.agendaEventSubtask.update({
      where: { id: subtaskId },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.completed !== undefined ? { completed: dto.completed } : {}),
      },
    });

    this.emitChanged(
      user.tenantId,
      eventId,
      evento.scope ?? 'GENERAL',
      evento.ownerUserId,
    );
    return toSubtaskResponse(atualizada);
  }

  /** `DELETE /agenda/:id/subtasks/:subtaskId` — remove a subtarefa. */
  async deleteSubtask(
    user: AuthUser,
    eventId: string,
    subtaskId: string,
  ): Promise<{ deleted: true; id: string }> {
    const evento = await this.loadEvent(user.tenantId, eventId);
    this.assertCanCollaborate(user, evento);

    const existente = await this.prisma.agendaEventSubtask.findFirst({
      where: { id: subtaskId, eventId },
      select: { id: true },
    });

    if (!existente) {
      throw new BusinessException(
        404,
        AGENDA_EXTRAS_ERROR_CODES.subtaskNotFound,
        'Subtarefa não encontrada neste agendamento.',
      );
    }

    await this.prisma.agendaEventSubtask.delete({ where: { id: subtaskId } });
    this.emitChanged(
      user.tenantId,
      eventId,
      evento.scope ?? 'GENERAL',
      evento.ownerUserId,
    );
    return { deleted: true, id: subtaskId };
  }

  /** `POST /agenda/:id/comments` — qualquer usuário do tenant pode comentar na agenda compartilhada; na pessoal, só o dono. */
  async createComment(
    user: AuthUser,
    eventId: string,
    dto: CreateAgendaCommentDto,
  ): Promise<AgendaCommentResponse> {
    const evento = await this.loadEvent(user.tenantId, eventId);
    this.assertCanComment(user, evento);
    const authorName = await this.resolveAuthorName(user.tenantId, user.userId);

    const criado = await this.prisma.agendaEventComment.create({
      data: {
        eventId,
        userId: user.userId,
        authorName,
        content: dto.content,
        // Registra automaticamente o autor como visualizador do comentário.
        views: {
          create: {
            userId: user.userId,
          },
        },
      },
      select: {
        id: true,
        content: true,
        userId: true,
        authorName: true,
        createdAt: true,
        updatedAt: true,
        user: { select: { avatarUpdatedAt: true } },
        views: {
          orderBy: [{ viewedAt: 'asc' }],
          select: {
            viewedAt: true,
            user: {
              select: { id: true, name: true, avatarUpdatedAt: true },
            },
          },
        },
      },
    });

    this.emitChanged(
      user.tenantId,
      eventId,
      evento.scope ?? 'GENERAL',
      evento.ownerUserId,
    );
    return toCommentResponse(criado);
  }

  /** `POST /agenda/:id/comments/views` — registra leitura em lote por comentário do evento. */
  async markCommentsViewed(
    user: AuthUser,
    eventId: string,
    dto: MarkCommentsViewedDto,
  ): Promise<{ comment_id: string; views: CommentViewItemResponse[] }[]> {
    const evento = await this.loadEvent(user.tenantId, eventId);
    this.assertCanView(user, evento);

    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const unicos = [
      ...new Set(dto.comment_ids.filter((id) => uuidRegex.test(id))),
    ];

    if (unicos.length === 0) return [];

    const validos = await this.prisma.agendaEventComment.findMany({
      where: { eventId, id: { in: unicos } },
      select: { id: true },
    });

    if (validos.length === 0) return [];

    const agora = new Date();
    await this.prisma.agendaEventCommentView.createMany({
      data: validos.map((comentario) => ({
        commentId: comentario.id,
        userId: user.userId,
        viewedAt: agora,
      })),
      skipDuplicates: true,
    });

    const atualizados = await this.prisma.agendaEventComment.findMany({
      where: { eventId, id: { in: validos.map((c) => c.id) } },
      select: {
        id: true,
        content: true,
        userId: true,
        authorName: true,
        createdAt: true,
        updatedAt: true,
        user: { select: { avatarUpdatedAt: true } },
        views: {
          orderBy: [{ viewedAt: 'asc' }],
          select: {
            viewedAt: true,
            user: {
              select: { id: true, name: true, avatarUpdatedAt: true },
            },
          },
        },
      },
    });

    return atualizados.map((comentario) => {
      const response = toCommentResponse(comentario);
      return {
        comment_id: response.id,
        views: response.views ?? [],
      };
    });
  }

  /** `PATCH /agenda/:id/comments/:commentId` — autor, dono do evento ou Admin. */
  async updateComment(
    user: AuthUser,
    eventId: string,
    commentId: string,
    dto: UpdateAgendaCommentDto,
  ): Promise<AgendaCommentResponse> {
    const evento = await this.loadEvent(user.tenantId, eventId);

    const comentario = await this.prisma.agendaEventComment.findFirst({
      where: { id: commentId, eventId },
      select: { id: true, userId: true },
    });

    if (!comentario) {
      throw new BusinessException(
        404,
        AGENDA_EXTRAS_ERROR_CODES.commentNotFound,
        'Comentário não encontrado neste agendamento.',
      );
    }

    this.assertCanManageEntry(user, evento, comentario.userId);

    const atualizado = await this.prisma.agendaEventComment.update({
      where: { id: commentId },
      data: { content: dto.content },
      select: {
        id: true,
        content: true,
        userId: true,
        authorName: true,
        createdAt: true,
        updatedAt: true,
        user: { select: { avatarUpdatedAt: true } },
        views: {
          orderBy: [{ viewedAt: 'asc' }],
          select: {
            viewedAt: true,
            user: {
              select: { id: true, name: true, avatarUpdatedAt: true },
            },
          },
        },
      },
    });

    this.emitChanged(
      user.tenantId,
      eventId,
      evento.scope ?? 'GENERAL',
      evento.ownerUserId,
    );
    return toCommentResponse(atualizado);
  }

  /** `DELETE /agenda/:id/comments/:commentId` — autor do comentário, dono do evento ou Admin. */
  async deleteComment(
    user: AuthUser,
    eventId: string,
    commentId: string,
  ): Promise<{ deleted: true; id: string }> {
    const evento = await this.loadEvent(user.tenantId, eventId);

    const comentario = await this.prisma.agendaEventComment.findFirst({
      where: { id: commentId, eventId },
      select: { id: true, userId: true },
    });

    if (!comentario) {
      throw new BusinessException(
        404,
        AGENDA_EXTRAS_ERROR_CODES.commentNotFound,
        'Comentário não encontrado neste agendamento.',
      );
    }

    this.assertCanManageEntry(user, evento, comentario.userId);

    await this.prisma.agendaEventComment.delete({ where: { id: commentId } });
    this.emitChanged(
      user.tenantId,
      eventId,
      evento.scope ?? 'GENERAL',
      evento.ownerUserId,
    );
    return { deleted: true, id: commentId };
  }

  /** `POST /agenda/:id/attachments` — anexa um arquivo (dono, participante ou Admin). */
  async uploadAttachment(
    user: AuthUser,
    eventId: string,
    file: UploadedAgendaFile | undefined,
  ): Promise<AgendaAttachmentResponse> {
    const evento = await this.loadEvent(user.tenantId, eventId);
    this.assertCanCollaborate(user, evento);

    if (!file || !file.buffer || file.size <= 0) {
      throw new BusinessException(
        400,
        AGENDA_EXTRAS_ERROR_CODES.invalidAttachment,
        'Selecione um arquivo válido para anexar.',
      );
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      throw new BusinessException(
        400,
        AGENDA_EXTRAS_ERROR_CODES.attachmentTooLarge,
        'O arquivo excede o limite de 10 MB.',
      );
    }

    const fileName = sanitizeFileName(file.originalname);
    const ext = extname(fileName).toLowerCase();
    const mimeType = (file.mimetype || 'application/octet-stream')
      .split(';')[0]
      .trim()
      .toLowerCase();

    if (
      !ALLOWED_ATTACHMENT_EXTENSIONS.has(ext) ||
      !ALLOWED_ATTACHMENT_MIMES.has(mimeType)
    ) {
      throw new BusinessException(
        400,
        AGENDA_EXTRAS_ERROR_CODES.attachmentTypeNotAllowed,
        'Tipo de arquivo não permitido. Envie PDF, imagem, texto, CSV, Office ou ZIP.',
      );
    }

    const total = await this.prisma.agendaEventAttachment.count({
      where: { eventId },
    });

    if (total >= MAX_ATTACHMENTS_PER_EVENT) {
      throw new BusinessException(
        400,
        AGENDA_EXTRAS_ERROR_CODES.attachmentLimitReached,
        `Este agendamento atingiu o limite de ${MAX_ATTACHMENTS_PER_EVENT} arquivos.`,
      );
    }

    const authorName = await this.resolveAuthorName(user.tenantId, user.userId);

    const anexo = await this.prisma.agendaEventAttachment.create({
      data: {
        eventId,
        userId: user.userId,
        authorName,
        fileName,
        mimeType,
        sizeBytes: file.size,
        content: Uint8Array.from(file.buffer),
      },
      select: {
        id: true,
        fileName: true,
        mimeType: true,
        sizeBytes: true,
        userId: true,
        authorName: true,
        createdAt: true,
      },
    });

    this.emitChanged(
      user.tenantId,
      eventId,
      evento.scope ?? 'GENERAL',
      evento.ownerUserId,
    );
    return toAttachmentResponse(anexo);
  }

  /** `GET /agenda/:id/attachments/:attachmentId/download` — devolve o binário para download. */
  async downloadAttachment(
    user: AuthUser,
    eventId: string,
    attachmentId: string,
  ): Promise<AgendaAttachmentDownload> {
    const evento = await this.loadEvent(user.tenantId, eventId);
    this.assertCanView(user, evento);

    const anexo = await this.prisma.agendaEventAttachment.findFirst({
      where: { id: attachmentId, eventId },
    });

    if (!anexo) {
      throw new BusinessException(
        404,
        AGENDA_EXTRAS_ERROR_CODES.attachmentNotFound,
        'Arquivo não encontrado neste agendamento.',
      );
    }

    return {
      fileName: anexo.fileName,
      mimeType: anexo.mimeType,
      sizeBytes: anexo.sizeBytes,
      buffer: Buffer.from(anexo.content),
    };
  }

  /** `DELETE /agenda/:id/attachments/:attachmentId` — autor do envio, dono do evento ou Admin. */
  async deleteAttachment(
    user: AuthUser,
    eventId: string,
    attachmentId: string,
  ): Promise<{ deleted: true; id: string }> {
    const evento = await this.loadEvent(user.tenantId, eventId);

    const anexo = await this.prisma.agendaEventAttachment.findFirst({
      where: { id: attachmentId, eventId },
      select: { id: true, userId: true },
    });

    if (!anexo) {
      throw new BusinessException(
        404,
        AGENDA_EXTRAS_ERROR_CODES.attachmentNotFound,
        'Arquivo não encontrado neste agendamento.',
      );
    }

    this.assertCanManageEntry(user, evento, anexo.userId);

    await this.prisma.agendaEventAttachment.delete({
      where: { id: attachmentId },
    });
    this.emitChanged(
      user.tenantId,
      eventId,
      evento.scope ?? 'GENERAL',
      evento.ownerUserId,
    );
    return { deleted: true, id: attachmentId };
  }

  private async loadEvent(
    tenantId: string,
    eventId: string,
  ): Promise<LoadedAgendaEvent> {
    const evento = await this.prisma.agendaEvent.findFirst({
      where: { id: eventId, tenantId, deletedAt: null },
      select: {
        id: true,
        ownerUserId: true,
        scope: true,
        participants: { select: { userId: true } },
      },
    });

    if (!evento) {
      throw new BusinessException(
        404,
        AGENDA_EXTRAS_ERROR_CODES.eventNotFound,
        'Evento não encontrado na agenda.',
      );
    }

    return evento;
  }

  private assertCanView(
    user: AuthUser,
    event: { ownerUserId: string; scope?: AgendaScopeValue },
  ): void {
    const scope: AgendaScopeValue = event.scope ?? 'GENERAL';

    if (scope === 'GENERAL' && user.operationalRole === 'FINANCEIRO') {
      throw new BusinessException(
        403,
        AGENDA_EXTRAS_ERROR_CODES.forbidden,
        'O perfil Financeiro não tem acesso à agenda geral.',
      );
    }

    if (
      scope === 'PERSONAL' &&
      event.ownerUserId !== user.userId &&
      user.operationalRole !== 'ADMIN'
    ) {
      throw new BusinessException(
        403,
        AGENDA_EXTRAS_ERROR_CODES.forbidden,
        'Você não tem permissão para visualizar este agendamento pessoal.',
      );
    }
  }

  private assertCanComment(user: AuthUser, event: LoadedAgendaEvent): void {
    const scope: AgendaScopeValue = event.scope ?? 'GENERAL';

    if (scope === 'GENERAL' && user.operationalRole === 'FINANCEIRO') {
      throw new BusinessException(
        403,
        AGENDA_EXTRAS_ERROR_CODES.forbidden,
        'O perfil Financeiro não tem acesso à agenda geral.',
      );
    }

    if (scope === 'PERSONAL' && event.ownerUserId !== user.userId) {
      throw new BusinessException(
        403,
        AGENDA_EXTRAS_ERROR_CODES.forbidden,
        'Você não pode comentar na agenda pessoal de outro usuário.',
      );
    }
  }

  private assertCanCollaborate(user: AuthUser, event: LoadedAgendaEvent): void {
    const scope: AgendaScopeValue = event.scope ?? 'GENERAL';

    if (scope === 'GENERAL' && user.operationalRole === 'FINANCEIRO') {
      throw new BusinessException(
        403,
        AGENDA_EXTRAS_ERROR_CODES.forbidden,
        'O perfil Financeiro não tem acesso à agenda geral.',
      );
    }

    const isOwner = event.ownerUserId === user.userId;

    if (scope === 'PERSONAL') {
      if (!isOwner) {
        throw new BusinessException(
          403,
          AGENDA_EXTRAS_ERROR_CODES.forbidden,
          'Você não pode alterar a agenda pessoal de outro usuário.',
        );
      }

      return;
    }

    const isAdmin = user.operationalRole === 'ADMIN';
    const isParticipant = event.participants.some(
      (participante) => participante.userId === user.userId,
    );

    if (!isAdmin && !isOwner && !isParticipant) {
      throw new BusinessException(
        403,
        AGENDA_EXTRAS_ERROR_CODES.forbidden,
        'Apenas o dono, os participantes ou o Administrador podem alterar este agendamento.',
      );
    }
  }

  private assertCanManageEntry(
    user: AuthUser,
    event: { ownerUserId: string; scope?: AgendaScopeValue },
    entryUserId: string | null,
  ): void {
    const scope: AgendaScopeValue = event.scope ?? 'GENERAL';

    if (scope === 'GENERAL' && user.operationalRole === 'FINANCEIRO') {
      throw new BusinessException(
        403,
        AGENDA_EXTRAS_ERROR_CODES.forbidden,
        'O perfil Financeiro não tem acesso à agenda geral.',
      );
    }

    if (scope === 'PERSONAL') {
      if (event.ownerUserId !== user.userId) {
        throw new BusinessException(
          403,
          AGENDA_EXTRAS_ERROR_CODES.forbidden,
          'Você não pode alterar a agenda pessoal de outro usuário.',
        );
      }

      return;
    }

    const allowed =
      user.operationalRole === 'ADMIN' ||
      event.ownerUserId === user.userId ||
      (entryUserId !== null && entryUserId === user.userId);

    if (!allowed) {
      throw new BusinessException(
        403,
        AGENDA_EXTRAS_ERROR_CODES.forbidden,
        'Você só pode remover itens que enviou ou em agendamentos seus.',
      );
    }
  }

  private async resolveAuthorName(
    tenantId: string,
    userId: string,
  ): Promise<string> {
    const pessoa = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
      select: { name: true },
    });

    return pessoa?.name ?? 'Colaborador';
  }

  private emitChanged(
    tenantId: string,
    eventId: string,
    scope: AgendaScopeValue = 'GENERAL',
    ownerUserId?: string,
  ): void {
    this.realtime.emit({
      tenantId,
      ...(scope === 'PERSONAL' && ownerUserId ? { userId: ownerUserId } : {}),
      type: 'agenda.changed',
      payload: { event_id: eventId },
    });
  }
}

/** Sanitiza o nome do arquivo para armazenamento e cabeçalho Content-Disposition. */
export function sanitizeFileName(raw: string): string {
  const ultimoSegmento = (raw || 'arquivo').split(/[\\/]/).pop() ?? '';
  const limpo = [...ultimoSegmento]
    .filter((caractere) => {
      const codigo = caractere.charCodeAt(0);
      return codigo >= 32 && codigo !== 127 && !'"<>|:*?'.includes(caractere);
    })
    .join('')
    .trim();

  if (!limpo) return 'arquivo';
  if (limpo.length <= 255) return limpo;

  const ext = extname(limpo);
  const stem = limpo.slice(0, Math.max(1, 255 - ext.length));
  return `${stem}${ext}`;
}

function toSubtaskResponse(subtask: {
  id: string;
  title: string;
  completed: boolean;
  position: number;
  createdAt: Date;
}): AgendaSubtaskResponse {
  return {
    id: subtask.id,
    title: subtask.title,
    completed: subtask.completed,
    position: subtask.position,
    created_at: subtask.createdAt,
  };
}

function toCommentResponse(comment: {
  id: string;
  content: string;
  userId: string | null;
  authorName: string;
  createdAt: Date;
  updatedAt: Date;
  user?: { avatarUpdatedAt?: Date | null } | null;
  views?: {
    viewedAt: Date;
    user: { id: string; name: string; avatarUpdatedAt?: Date | null };
  }[];
}): AgendaCommentResponse {
  return {
    id: comment.id,
    content: comment.content,
    author_id: comment.userId,
    author_name: comment.authorName,
    author_avatar_url: comment.userId
      ? buildUserAvatarUrl(comment.userId, comment.user?.avatarUpdatedAt)
      : null,
    created_at: comment.createdAt,
    updated_at: comment.updatedAt,
    views: buildCommentViews(comment),
  };
}

function toAttachmentResponse(attachment: {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  userId: string | null;
  authorName: string;
  createdAt: Date;
}): AgendaAttachmentResponse {
  return {
    id: attachment.id,
    file_name: attachment.fileName,
    mime_type: attachment.mimeType,
    size_bytes: attachment.sizeBytes,
    author_id: attachment.userId,
    author_name: attachment.authorName,
    created_at: attachment.createdAt,
  };
}
