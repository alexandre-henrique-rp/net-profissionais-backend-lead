import { extname } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  extractDocumentPreviewText,
  type TaskAttachmentTextPreview,
} from './task-attachment-preview.js';
import { TASK_ERROR_CODES } from './task-errors.js';
import { isUuid } from './task-ids.js';
import { TaskPagesService } from './task-pages.service.js';

/** Tamanho máximo por anexo de tarefa (10 MB). */
export const MAX_TASK_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** Limite de anexos por tarefa para manter o armazenamento previsível. */
export const MAX_ATTACHMENTS_PER_TASK = 20;

export const ALLOWED_TASK_ATTACHMENT_EXTENSIONS = new Set([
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

export const ALLOWED_TASK_ATTACHMENT_MIMES = new Set([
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
export interface UploadedTaskFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface TaskAttachmentResponse {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  author_id: string | null;
  author_name: string;
  created_at: Date;
}

export interface TaskAttachmentBinary {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  buffer: Buffer;
}

interface LoadedTask {
  id: string;
  pageId: string;
  createdById: string | null;
}

const ATTACHMENT_SELECT = {
  id: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  userId: true,
  authorName: true,
  createdAt: true,
} as const;

/**
 * Anexos de uma tarefa (armazenados no PostgreSQL).
 *
 * Qualquer membro da página lê, envia e baixa; excluir é permitido para quem
 * enviou, para quem criou a tarefa ou para o Administrador.
 */
@Injectable()
export class TaskAttachmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pages: TaskPagesService,
  ) {}

  /** `GET /tasks/:id/attachments` — lista os metadados dos anexos da tarefa. */
  async list(
    user: AuthUser,
    taskId: string,
  ): Promise<TaskAttachmentResponse[]> {
    const tarefa = await this.loadTask(user, taskId);

    const anexos = await this.prisma.taskAttachment.findMany({
      where: { taskId: tarefa.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: ATTACHMENT_SELECT,
    });

    return anexos.map(toAttachmentResponse);
  }

  /** `POST /tasks/:id/attachments` — anexa um arquivo à tarefa (até 10 MB). */
  async upload(
    user: AuthUser,
    taskId: string,
    file: UploadedTaskFile | undefined,
  ): Promise<TaskAttachmentResponse> {
    const tarefa = await this.loadTask(user, taskId);

    if (!file || !file.buffer || file.size <= 0) {
      throw new BusinessException(
        400,
        TASK_ERROR_CODES.invalidAttachment,
        'Selecione um arquivo válido para anexar.',
      );
    }

    if (file.size > MAX_TASK_ATTACHMENT_BYTES) {
      throw new BusinessException(
        400,
        TASK_ERROR_CODES.attachmentTooLarge,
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
      !ALLOWED_TASK_ATTACHMENT_EXTENSIONS.has(ext) ||
      !ALLOWED_TASK_ATTACHMENT_MIMES.has(mimeType)
    ) {
      throw new BusinessException(
        400,
        TASK_ERROR_CODES.attachmentTypeNotAllowed,
        'Tipo de arquivo não permitido. Envie PDF, imagem, texto, CSV, Office ou ZIP.',
      );
    }

    const total = await this.prisma.taskAttachment.count({
      where: { taskId: tarefa.id },
    });

    if (total >= MAX_ATTACHMENTS_PER_TASK) {
      throw new BusinessException(
        400,
        TASK_ERROR_CODES.attachmentLimitReached,
        `Esta tarefa atingiu o limite de ${MAX_ATTACHMENTS_PER_TASK} arquivos.`,
      );
    }

    const authorName = await this.authorName(user);

    const anexo = await this.prisma.taskAttachment.create({
      data: {
        taskId: tarefa.id,
        userId: user.userId,
        authorName,
        fileName,
        mimeType,
        sizeBytes: file.size,
        content: Uint8Array.from(file.buffer),
      },
      select: ATTACHMENT_SELECT,
    });

    return toAttachmentResponse(anexo);
  }

  /** `GET /tasks/:id/attachments/:attachmentId/preview` ou `download`. */
  async getBinary(
    user: AuthUser,
    taskId: string,
    attachmentId: string,
  ): Promise<TaskAttachmentBinary> {
    const tarefa = await this.loadTask(user, taskId);

    const anexo = isUuid(attachmentId)
      ? await this.prisma.taskAttachment.findFirst({
          where: { id: attachmentId, taskId: tarefa.id },
        })
      : null;

    if (!anexo) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.attachmentNotFound,
        'Arquivo não encontrado nesta tarefa.',
      );
    }

    return {
      fileName: anexo.fileName,
      mimeType: anexo.mimeType,
      sizeBytes: anexo.sizeBytes,
      buffer: Buffer.from(anexo.content),
    };
  }

  /** `GET /tasks/:id/attachments/:attachmentId/preview-text` — prévia da 1ª página. */
  async getPreviewText(
    user: AuthUser,
    taskId: string,
    attachmentId: string,
  ): Promise<TaskAttachmentTextPreview | null> {
    const file = await this.getBinary(user, taskId, attachmentId);

    return extractDocumentPreviewText(
      file.fileName,
      file.mimeType,
      file.buffer,
    );
  }

  /** `DELETE /tasks/:id/attachments/:attachmentId` — autor, criador da tarefa ou Admin. */
  async remove(
    user: AuthUser,
    taskId: string,
    attachmentId: string,
  ): Promise<{ deleted: true; id: string }> {
    const tarefa = await this.loadTask(user, taskId);

    const anexo = isUuid(attachmentId)
      ? await this.prisma.taskAttachment.findFirst({
          where: { id: attachmentId, taskId: tarefa.id },
          select: { id: true, userId: true },
        })
      : null;

    if (!anexo) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.attachmentNotFound,
        'Arquivo não encontrado nesta tarefa.',
      );
    }

    const podeExcluir =
      user.operationalRole === 'ADMIN' ||
      anexo.userId === user.userId ||
      tarefa.createdById === user.userId;

    if (!podeExcluir) {
      throw new BusinessException(
        403,
        TASK_ERROR_CODES.forbidden,
        'Só quem enviou o arquivo, quem criou a tarefa ou o Administrador pode excluí-lo.',
      );
    }

    await this.prisma.taskAttachment.delete({
      where: { id: anexo.id },
    });

    return { deleted: true, id: anexo.id };
  }

  private async loadTask(user: AuthUser, taskId: string): Promise<LoadedTask> {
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

  private async authorName(user: AuthUser): Promise<string> {
    const registro = await this.prisma.user.findFirst({
      where: { id: user.userId, tenantId: user.tenantId },
      select: { name: true },
    });

    return registro?.name ?? 'Colaborador';
  }
}

function sanitizeFileName(rawName: string | undefined): string {
  const ultimoSegmento = (rawName ?? 'arquivo')
    .split(/[/\\]/)
    .filter(Boolean)
    .pop();

  const limpo = Array.from(ultimoSegmento ?? 'arquivo')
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

function toAttachmentResponse(attachment: {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  userId: string | null;
  authorName: string;
  createdAt: Date;
}): TaskAttachmentResponse {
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
