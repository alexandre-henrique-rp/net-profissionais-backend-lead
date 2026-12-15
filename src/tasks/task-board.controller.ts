import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { CreateTaskDto } from './dto/task-board.dto.js';
import { TaskBoardService } from './task-board.service.js';

/** Quadro da página e criação rápida de tarefa. */
@ApiTags('tasks')
@ApiCookieAuth('np_session')
@Controller('tasks/pages')
export class TaskBoardController {
  constructor(private readonly board: TaskBoardService) {}

  @Get(':id/board')
  @ApiOperation({
    summary: 'Quadro da página: colunas, tarefas e contadores',
    description:
      'Montado com um número fixo de consultas — sem uma consulta por card.',
  })
  @ApiResponse({ status: 200, description: 'Quadro da página.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  @ApiResponse({ status: 404, description: '`TASK_PAGE_NOT_FOUND`.' })
  getBoard(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.board.board(user, id);
  }

  @Post(':id/tasks')
  @ApiOperation({
    summary: 'Criação rápida de tarefa',
    description:
      'Só o título: a tarefa entra no fim da coluna, sem descrição e sem responsável.',
  })
  @ApiResponse({ status: 201, description: 'Tarefa criada.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  @ApiResponse({
    status: 404,
    description: '`TASK_PAGE_NOT_FOUND` ou `TASK_COLUMN_NOT_FOUND`.',
  })
  createTask(
    @Param('id') id: string,
    @Body() dto: CreateTaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.board.createTask(user, id, dto);
  }
}
