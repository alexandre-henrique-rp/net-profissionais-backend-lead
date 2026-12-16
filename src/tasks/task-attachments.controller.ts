import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiOperation,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import {
  MAX_TASK_ATTACHMENT_BYTES,
  TaskAttachmentsService,
  type UploadedTaskFile,
} from './task-attachments.service.js';

/** Arquivos anexados às tarefas, com download e prévia para imagens e documentos. */
@ApiTags('tasks')
@ApiCookieAuth('np_session')
@Controller('tasks')
export class TaskAttachmentsController {
  constructor(private readonly attachments: TaskAttachmentsService) {}

  @Get(':id/attachments')
  @ApiOperation({ summary: 'Lista os arquivos anexados da tarefa' })
  @ApiResponse({ status: 200, description: 'Lista de anexos.' })
  list(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.attachments.list(user, id);
  }

  @Post(':id/attachments')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_TASK_ATTACHMENT_BYTES },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: 'Anexa um arquivo à tarefa (até 10 MB)' })
  @ApiResponse({ status: 201, description: 'Arquivo anexado.' })
  upload(
    @Param('id') id: string,
    @UploadedFile() file: UploadedTaskFile | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.attachments.upload(user, id, file);
  }

  @Get(':id/attachments/:attachmentId/preview')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiProduces('application/octet-stream')
  @ApiOperation({
    summary: 'Devolve o arquivo inline para prévia de imagem ou PDF',
  })
  @ApiResponse({ status: 200, description: 'Conteúdo inline do arquivo.' })
  async preview(
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<StreamableFile> {
    const file = await this.attachments.getBinary(user, id, attachmentId);
    const safeAscii = file.fileName.replace(/[^\x20-\x7e]/g, '_');

    return new StreamableFile(file.buffer, {
      type: file.mimeType,
      disposition: `inline; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      length: file.sizeBytes,
    });
  }

  @Get(':id/attachments/:attachmentId/preview-text')
  @ApiOperation({
    summary: 'Extrai a prévia textual da primeira página de documentos',
  })
  @ApiResponse({
    status: 200,
    description: 'Prévia da primeira página ou null para tipos binários.',
  })
  async previewText(
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    const preview = await this.attachments.getPreviewText(
      user,
      id,
      attachmentId,
    );

    return { preview };
  }

  @Get(':id/attachments/:attachmentId/download')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiProduces('application/octet-stream')
  @ApiOperation({ summary: 'Baixa um arquivo anexado à tarefa' })
  @ApiResponse({ status: 200, description: 'Conteúdo binário do arquivo.' })
  async download(
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<StreamableFile> {
    const file = await this.attachments.getBinary(user, id, attachmentId);
    const safeAscii = file.fileName.replace(/[^\x20-\x7e]/g, '_');

    return new StreamableFile(file.buffer, {
      type: file.mimeType,
      disposition: `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      length: file.sizeBytes,
    });
  }

  @Delete(':id/attachments/:attachmentId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove um arquivo anexado à tarefa' })
  @ApiResponse({ status: 200, description: 'Arquivo removido.' })
  remove(
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.attachments.remove(user, id, attachmentId);
  }
}
