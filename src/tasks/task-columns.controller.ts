import {
  Body,
  Controller,
  Delete,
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
import {
  CreateTaskColumnDto,
  UpdateTaskColumnDto,
} from './dto/task-column.dto.js';
import { TaskColumnsService } from './task-columns.service.js';

/**
 * Colunas da página de tarefas.
 *
 * Criar, renomear, reordenar e excluir é de qualquer membro da página; o
 * Administrador passa por cima. Coluna com tarefa só sai com `move_to`.
 */
@ApiTags('tasks')
@ApiCookieAuth('np_session')
@Controller('tasks')
export class TaskColumnsController {
  constructor(private readonly columns: TaskColumnsService) {}

  @Post('pages/:id/columns')
  @ApiOperation({ summary: 'Cria uma coluna na página' })
  @ApiResponse({ status: 201, description: 'Coluna criada.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  @ApiResponse({ status: 404, description: '`TASK_PAGE_NOT_FOUND`.' })
  create(
    @Param('id') id: string,
    @Body() dto: CreateTaskColumnDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.columns.create(user, id, dto);
  }

  @Patch('columns/:id')
  @ApiOperation({
    summary: 'Renomeia, reordena ou marca a coluna como concluído',
    description:
      'Quando a coluna vira de concluído, as tarefas dela acompanham o estado.',
  })
  @ApiResponse({ status: 200, description: 'Coluna atualizada.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  @ApiResponse({ status: 404, description: '`TASK_COLUMN_NOT_FOUND`.' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateTaskColumnDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.columns.update(user, id, dto);
  }

  @Delete('columns/:id')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Exclui a coluna',
    description:
      'Coluna vazia sai direto. Com tarefa, informe `move_to` com a coluna que recebe as tarefas.',
  })
  @ApiResponse({ status: 200, description: 'Coluna excluída.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  @ApiResponse({ status: 404, description: '`TASK_COLUMN_NOT_FOUND`.' })
  @ApiResponse({
    status: 422,
    description: '`COLUMN_NOT_EMPTY` — há tarefa e nenhum destino válido.',
  })
  remove(
    @Param('id') id: string,
    @Query('move_to') moveTo: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.columns.remove(user, id, moveTo);
  }

  @Post('columns/:id/restore')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Desfaz a exclusão da coluna',
    description:
      'A coluna volta para o fim da página. As tarefas movidas na exclusão continuam na coluna de destino.',
  })
  @ApiResponse({ status: 200, description: 'Coluna restaurada.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  @ApiResponse({ status: 404, description: '`TASK_COLUMN_NOT_FOUND`.' })
  restore(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.columns.restore(user, id);
  }
}
