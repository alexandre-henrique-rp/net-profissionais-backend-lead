import { Body, Controller, Param, Patch } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { UpdateTaskDto } from './dto/task-board.dto.js';
import { TaskBoardService } from './task-board.service.js';

/**
 * Tarefas soltas.
 *
 * Por enquanto só mover (coluna e posição). Os campos do drawer — título,
 * descrição, responsável, vencimento, prioridade — entram na etapa 5.
 */
@ApiTags('tasks')
@ApiCookieAuth('np_session')
@Controller('tasks')
export class TaskTasksController {
  constructor(private readonly board: TaskBoardService) {}

  @Patch(':id')
  @ApiOperation({
    summary: 'Move a tarefa de coluna e/ou de posição',
    description:
      'As duas colunas envolvidas saem normalizadas e a tarefa herda o estado de concluído da coluna de destino.',
  })
  @ApiResponse({ status: 200, description: 'Tarefa movida.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  @ApiResponse({
    status: 404,
    description: '`TASK_NOT_FOUND` ou `TASK_COLUMN_NOT_FOUND`.',
  })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateTaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.board.moveTask(user, id, dto);
  }
}
