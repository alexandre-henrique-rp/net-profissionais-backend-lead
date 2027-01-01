import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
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
import { MarkCommentsViewedDto } from '../common/dto/mark-comments-viewed.dto.js';
import { Roles } from '../common/auth/roles.decorator.js';
import {
  AgendaQueryDto,
  CreateAgendaEventDto,
  UpdateAgendaEventDto,
} from './dto/agenda-event.dto.js';
import { UpdateAgendaNotificationDto } from './dto/agenda-notification.dto.js';
import {
  CreateAgendaCommentDto,
  CreateAgendaSubtaskDto,
  UpdateAgendaCommentDto,
  UpdateAgendaSubtaskDto,
} from './dto/agenda-event-extras.dto.js';
import {
  AgendaExtrasService,
  MAX_ATTACHMENT_BYTES,
  type UploadedAgendaFile,
} from './agenda-extras.service.js';
import { AgendaNotificationsService } from './agenda-notifications.service.js';
import { AgendaService } from './agenda.service.js';

/**
 * Agenda compartilhada do time.
 *
 * Todos os papéis veem a agenda da corporação; o evento é editado pelo dono
 * (ou pelo Administrador) — ADR-007.
 */
@ApiTags('agenda')
@ApiCookieAuth('np_session')
@Controller('agenda')
export class AgendaController {
  constructor(
    private readonly agenda: AgendaService,
    private readonly extras: AgendaExtrasService,
    private readonly notifications: AgendaNotificationsService,
  ) {}

  @Get()
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Eventos da agenda no período',
    description:
      'Todos os usuários do tenant veem todos os eventos. Aceita `from`/`to` (ISO 8601) e `tenant_lead_id` para listar os eventos de um lead.',
  })
  @ApiResponse({ status: 200, description: 'Eventos do período.' })
  list(@Query() query: AgendaQueryDto, @CurrentUser() user: AuthUser) {
    return this.agenda.list(user, query);
  }

  @Get('people')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR')
  @ApiOperation({
    summary: 'Diretório do time com a cor de cada pessoa',
    description:
      'Atribui a cor de quem ainda não tem (primeira livre da paleta, sem repetir no tenant).',
  })
  @ApiResponse({ status: 200, description: 'Pessoas e cores.' })
  people(@CurrentUser() user: AuthUser) {
    return this.agenda.people(user);
  }

  @Post()
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Cria um evento na agenda',
    description:
      'O dono é quem cria e o evento recebe a cor dele. `ends_at` precisa ser depois de `starts_at`.',
  })
  @ApiResponse({ status: 201, description: 'Evento criado.' })
  @ApiResponse({
    status: 400,
    description: '`INVALID_RANGE` — fim antes do início.',
  })
  create(@Body() dto: CreateAgendaEventDto, @CurrentUser() user: AuthUser) {
    return this.agenda.create(user, dto);
  }

  @Patch(':id')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Edita um evento (dono ou Administrador)' })
  @ApiResponse({ status: 200, description: 'Evento atualizado.' })
  @ApiResponse({ status: 403, description: 'O evento é de outra pessoa.' })
  @ApiResponse({ status: 404, description: '`EVENT_NOT_FOUND`.' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateAgendaEventDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.agenda.update(user, id, dto);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Marca o evento como concluído (dono ou Administrador)',
    description: 'Grava `completed_at`. Chamar de novo mantém a data original.',
  })
  @ApiResponse({ status: 200, description: 'Evento concluído.' })
  @ApiResponse({ status: 403, description: 'O evento é de outra pessoa.' })
  @ApiResponse({ status: 404, description: '`EVENT_NOT_FOUND`.' })
  complete(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.agenda.complete(user, id);
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Desfaz a conclusão do evento (dono ou Administrador)',
  })
  @ApiResponse({ status: 200, description: 'Evento reaberto.' })
  @ApiResponse({ status: 403, description: 'O evento é de outra pessoa.' })
  @ApiResponse({ status: 404, description: '`EVENT_NOT_FOUND`.' })
  reopen(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.agenda.reopen(user, id);
  }

  @Delete(':id')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Apaga um evento (dono ou Administrador)' })
  @ApiResponse({ status: 200, description: 'Evento apagado.' })
  @ApiResponse({ status: 403, description: 'O evento é de outra pessoa.' })
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.agenda.remove(user, id);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Desfaz a exclusão do evento (dono ou Administrador)',
    description:
      'O evento volta para a agenda com subtarefas, comentários, anexos e preferências de notificação.',
  })
  @ApiResponse({ status: 200, description: 'Evento restaurado.' })
  @ApiResponse({ status: 403, description: 'O evento é de outra pessoa.' })
  @ApiResponse({ status: 404, description: '`EVENT_NOT_FOUND`.' })
  restore(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.agenda.restore(user, id);
  }

  @Get(':id/details')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Subtarefas, comentários e anexos do agendamento',
  })
  @ApiResponse({
    status: 200,
    description: 'Detalhes colaborativos do evento.',
  })
  @ApiResponse({ status: 404, description: '`EVENT_NOT_FOUND`.' })
  details(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.extras.getDetails(user, id);
  }

  @Get(':id/notifications')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'A minha preferência de notificação e a flag do cliente',
    description:
      'A preferência é de quem chama; a flag do cliente é do evento e decide o dono ou um Administrador.',
  })
  @ApiResponse({ status: 200, description: '`{ enabled, notify_client }`.' })
  @ApiResponse({
    status: 403,
    description: 'Não é dono, participante nem Administrador.',
  })
  @ApiResponse({ status: 404, description: '`EVENT_NOT_FOUND`.' })
  getNotifications(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.notifications.get(user, id);
  }

  @Patch(':id/notifications')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Liga ou desliga a minha notificação do evento',
    description:
      'Mexe só na preferência de quem chama: os outros participantes continuam recebendo.',
  })
  @ApiResponse({ status: 200, description: 'Preferência atualizada.' })
  @ApiResponse({
    status: 403,
    description: 'Não é dono, participante nem Administrador.',
  })
  @ApiResponse({ status: 404, description: '`EVENT_NOT_FOUND`.' })
  updateNotifications(
    @Param('id') id: string,
    @Body() dto: UpdateAgendaNotificationDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notifications.update(user, id, dto);
  }

  @Post(':id/subtasks')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Adiciona uma subtarefa ao agendamento' })
  @ApiResponse({ status: 201, description: 'Subtarefa criada.' })
  createSubtask(
    @Param('id') id: string,
    @Body() dto: CreateAgendaSubtaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.extras.createSubtask(user, id, dto);
  }

  @Patch(':id/subtasks/:subtaskId')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Atualiza título ou conclusão da subtarefa' })
  @ApiResponse({ status: 200, description: 'Subtarefa atualizada.' })
  updateSubtask(
    @Param('id') id: string,
    @Param('subtaskId') subtaskId: string,
    @Body() dto: UpdateAgendaSubtaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.extras.updateSubtask(user, id, subtaskId, dto);
  }

  @Delete(':id/subtasks/:subtaskId')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Remove uma subtarefa do agendamento' })
  @ApiResponse({ status: 200, description: 'Subtarefa removida.' })
  deleteSubtask(
    @Param('id') id: string,
    @Param('subtaskId') subtaskId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.extras.deleteSubtask(user, id, subtaskId);
  }

  @Post(':id/comments')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Publica um comentário no agendamento' })
  @ApiResponse({ status: 201, description: 'Comentário publicado.' })
  createComment(
    @Param('id') id: string,
    @Body() dto: CreateAgendaCommentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.extras.createComment(user, id, dto);
  }

  @Patch(':id/comments/:commentId')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Edita um comentário do agendamento' })
  @ApiResponse({ status: 200, description: 'Comentário editado.' })
  @ApiResponse({
    status: 403,
    description: 'Não é autor, dono do evento nem Administrador.',
  })
  @ApiResponse({ status: 404, description: '`COMMENT_NOT_FOUND`.' })
  updateComment(
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @Body() dto: UpdateAgendaCommentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.extras.updateComment(user, id, commentId, dto);
  }

  @Post(':id/comments/views')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Registra visualizações em lote por comentário do agendamento',
  })
  @ApiResponse({ status: 200, description: 'Visualizações atualizadas.' })
  markCommentsViewed(
    @Param('id') id: string,
    @Body() dto: MarkCommentsViewedDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.extras.markCommentsViewed(user, id, dto);
  }

  @Delete(':id/comments/:commentId')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Remove um comentário do agendamento' })
  @ApiResponse({ status: 200, description: 'Comentário removido.' })
  deleteComment(
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.extras.deleteComment(user, id, commentId);
  }

  @Post(':id/attachments')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_ATTACHMENT_BYTES } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: 'Anexa um arquivo ao agendamento (até 10 MB)' })
  @ApiResponse({ status: 201, description: 'Arquivo anexado.' })
  uploadAttachment(
    @Param('id') id: string,
    @UploadedFile() file: UploadedAgendaFile | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.extras.uploadAttachment(user, id, file);
  }

  @Get(':id/attachments/:attachmentId/download')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiProduces('application/octet-stream')
  @ApiOperation({ summary: 'Baixa um arquivo anexado ao agendamento' })
  @ApiResponse({ status: 200, description: 'Conteúdo binário do arquivo.' })
  async downloadAttachment(
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<StreamableFile> {
    const file = await this.extras.downloadAttachment(user, id, attachmentId);
    const safeAscii = file.fileName.replace(/[^\x20-\x7e]/g, '_');

    return new StreamableFile(file.buffer, {
      type: file.mimeType,
      disposition: `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      length: file.sizeBytes,
    });
  }

  @Delete(':id/attachments/:attachmentId')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Remove um arquivo anexado ao agendamento' })
  @ApiResponse({ status: 200, description: 'Arquivo removido.' })
  deleteAttachment(
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.extras.deleteAttachment(user, id, attachmentId);
  }
}
