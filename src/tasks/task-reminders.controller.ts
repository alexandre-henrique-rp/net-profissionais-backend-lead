import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { CreateTaskReminderDto } from './dto/task-reminder.dto.js';
import { TaskRemindersService } from './task-reminders.service.js';

/**
 * Lembretes da tarefa — cada pessoa cria e cancela os seus.
 *
 * Sem notificação por padrão: quem não cria lembrete não é avisado.
 */
@ApiTags('tasks')
@ApiCookieAuth('np_session')
@Controller('tasks')
export class TaskRemindersController {
  constructor(private readonly reminders: TaskRemindersService) {}

  @Get(':id/reminders')
  @ApiOperation({
    summary: 'Meus lembretes nesta tarefa',
    description:
      'Só os da pessoa que chama; o lembrete de outra pessoa não aparece.',
  })
  @ApiResponse({ status: 200, description: 'Lista de lembretes.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro da página.',
  })
  @ApiResponse({ status: 404, description: '`TASK_NOT_FOUND`.' })
  list(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.reminders.list(user, id);
  }

  @Post(':id/reminders')
  @ApiOperation({
    summary: 'Cria um lembrete só para mim',
    description:
      'O instante precisa ser futuro; a resposta é a lista dos meus lembretes.',
  })
  @ApiResponse({ status: 201, description: 'Lembretes da tarefa.' })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — instante no passado ou inválido.',
  })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro da página.',
  })
  @ApiResponse({ status: 404, description: '`TASK_NOT_FOUND`.' })
  create(
    @Param('id') id: string,
    @Body() dto: CreateTaskReminderDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reminders.create(user, id, dto);
  }

  @Delete(':id/reminders/:reminderId')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Cancela o meu lembrete',
    description:
      'Lembrete de outra pessoa responde 404: a leitura e a escrita são pessoais.',
  })
  @ApiResponse({ status: 200, description: 'Lembrete cancelado.' })
  @ApiResponse({ status: 404, description: '`TASK_REMINDER_NOT_FOUND`.' })
  remove(
    @Param('id') id: string,
    @Param('reminderId') reminderId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reminders.remove(user, id, reminderId);
  }
}
