import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Patch,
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
import {
  CreateTaskSubtaskDto,
  ReorderTaskSubtasksDto,
  UpdateTaskSubtaskDto,
} from './dto/task-subtask.dto.js';
import { TaskSubtasksService } from './task-subtasks.service.js';

/**
 * Subtarefas da tarefa.
 *
 * A rota de reordenação é declarada **antes** da rota com `:subtaskId`: o
 * Express casa na ordem de registro e `reorder` cairia no parâmetro.
 */
@ApiTags('tasks')
@ApiCookieAuth('np_session')
@Controller('tasks')
export class TaskSubtasksController {
  constructor(private readonly subtasks: TaskSubtasksService) {}

  @Post(':id/subtasks')
  @ApiOperation({ summary: 'Cria uma subtarefa no fim da lista' })
  @ApiResponse({ status: 201, description: 'Subtarefa criada.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  @ApiResponse({ status: 404, description: '`TASK_NOT_FOUND`.' })
  create(
    @Param('id') id: string,
    @Body() dto: CreateTaskSubtaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.subtasks.create(user, id, dto);
  }

  @Patch(':id/subtasks/reorder')
  @ApiOperation({
    summary: 'Reordena as subtarefas',
    description:
      'Um único pedido por arrasto, em transação. A lista precisa ser exatamente a das subtarefas atuais.',
  })
  @ApiResponse({ status: 200, description: 'Subtarefas na nova ordem.' })
  @ApiResponse({
    status: 422,
    description: '`TASK_SUBTASK_ORDER_MISMATCH` — a lista mudou.',
  })
  reorder(
    @Param('id') id: string,
    @Body() dto: ReorderTaskSubtasksDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.subtasks.reorder(user, id, dto);
  }

  @Patch(':id/subtasks/:subtaskId')
  @ApiOperation({ summary: 'Renomeia ou conclui a subtarefa' })
  @ApiResponse({ status: 200, description: 'Subtarefa atualizada.' })
  @ApiResponse({ status: 404, description: '`TASK_SUBTASK_NOT_FOUND`.' })
  update(
    @Param('id') id: string,
    @Param('subtaskId') subtaskId: string,
    @Body() dto: UpdateTaskSubtaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.subtasks.update(user, id, subtaskId, dto);
  }

  @Delete(':id/subtasks/:subtaskId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Exclui a subtarefa' })
  @ApiResponse({ status: 200, description: 'Subtarefa excluída.' })
  @ApiResponse({ status: 404, description: '`TASK_SUBTASK_NOT_FOUND`.' })
  remove(
    @Param('id') id: string,
    @Param('subtaskId') subtaskId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.subtasks.remove(user, id, subtaskId);
  }
}
