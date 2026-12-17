import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { Roles } from '../common/auth/roles.decorator.js';
import {
  CreateLeadTaskDto,
  NotificationsQueryDto,
} from './dto/lead-task.dto.js';
import { BroadcastNotificationDto } from './dto/broadcast.dto.js';
import { NotificationsService } from './notifications.service.js';

/**
 * Central de notificações (sino) e alertas de lead.
 *
 * A notificação é **pessoal** (`userId`); o alerta de lead é privado de quem
 * criou — o Administrador enxerga todos (ADR-010).
 */
@ApiTags('notifications')
@ApiCookieAuth('np_session')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Notificações da pessoa',
    description:
      'Mais recentes primeiro. `unread_only=true` traz só as não lidas.',
  })
  @ApiResponse({ status: 200, description: 'Notificações.' })
  list(@Query() query: NotificationsQueryDto, @CurrentUser() user: AuthUser) {
    return this.notifications.list(user, query.unread_only === true);
  }

  @Get('unread-count')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Quantidade de notificações não lidas' })
  @ApiResponse({ status: 200, description: 'Contador de não lidas.' })
  unreadCount(@CurrentUser() user: AuthUser) {
    return this.notifications.unreadCount(user);
  }

  @Post('broadcast')
  @HttpCode(200)
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Comunicado do Administrador para o time',
    description:
      'Cria uma notificação para cada pessoa ativa da corporação e envia o aviso para os aparelhos dela.',
  })
  @ApiResponse({ status: 200, description: 'Quantidade de pessoas avisadas.' })
  @ApiResponse({ status: 403, description: 'Só o Administrador envia.' })
  broadcast(
    @Body() dto: BroadcastNotificationDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notifications.broadcast(user, dto);
  }

  @Post(':id/read')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Marca uma notificação como lida' })
  @ApiResponse({ status: 200, description: 'Notificação lida.' })
  @ApiResponse({ status: 404, description: 'A notificação não é da pessoa.' })
  markRead(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.notifications.markRead(user, id);
  }

  @Post('read-all')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Marca todas as notificações como lidas' })
  @ApiResponse({ status: 200, description: 'Quantidade marcada.' })
  markAllRead(@CurrentUser() user: AuthUser) {
    return this.notifications.markAllRead(user);
  }
}

/**
 * Alertas (tarefas) do vendedor sobre um lead.
 *
 * Vivem **dentro da ficha do lead** e não entram na agenda — quando o prazo
 * vence, o alerta vira notificação do sino.
 */
@ApiTags('notifications')
@ApiCookieAuth('np_session')
@Controller('leads')
export class LeadTasksController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get(':id/tasks')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Alertas do vendedor sobre o lead',
    description:
      'O alerta é privado: só o criador (ou o Administrador) enxerga a lista.',
  })
  @ApiResponse({ status: 200, description: 'Alertas do lead.' })
  listTasks(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.notifications.listTasks(user, id);
  }

  @Post(':id/tasks')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Cria um alerta sobre o lead',
    description:
      'O alerta **não** entra na agenda: vira notificação quando o prazo vence. É privado de quem cria.',
  })
  @ApiResponse({ status: 201, description: 'Alerta criado.' })
  @ApiResponse({ status: 404, description: 'O lead não está na corporação.' })
  createTask(
    @Param('id') id: string,
    @Body() dto: CreateLeadTaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notifications.createTask(user, id, dto);
  }

  @Patch(':id/tasks/:taskId')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Conclui (ou reabre) um alerta do lead' })
  @ApiResponse({ status: 200, description: 'Alerta atualizado.' })
  @ApiResponse({ status: 403, description: 'O alerta é de outra pessoa.' })
  @ApiResponse({ status: 404, description: 'O alerta não existe neste lead.' })
  completeTask(
    @Param('id') id: string,
    @Param('taskId') taskId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notifications.completeTask(user, id, taskId, true);
  }
}
