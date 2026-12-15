import { Controller, HttpCode, Param, Post } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { TaskViewsService } from './task-views.service.js';

/** "Visto por": registra que a pessoa abriu a tarefa. */
@ApiTags('tasks')
@ApiCookieAuth('np_session')
@Controller('tasks')
export class TaskViewsController {
  constructor(private readonly views: TaskViewsService) {}

  @Post(':id/view')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Registra que a pessoa abriu a tarefa',
    description:
      'Idempotente por (tarefa, pessoa): a primeira vez grava a primeira e a última visualização; as seguintes só a última.',
  })
  @ApiResponse({ status: 200, description: 'Visualização registrada.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  @ApiResponse({ status: 404, description: '`TASK_NOT_FOUND`.' })
  register(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.views.register(user, id);
  }
}
