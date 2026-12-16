import {
  Body,
  Controller,
  Delete,
  Get,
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
import { UpdateTaskDto } from './dto/task-board.dto.js';
import { LinkTaskLabelDto } from './dto/task-label.dto.js';
import { AddTaskParticipantDto } from './dto/task-participant.dto.js';
import { TaskDetailService } from './task-detail.service.js';

/**
 * Tarefas soltas: o painel da tarefa.
 *
 * Mover (coluna e posição) e editar os campos passam pelo mesmo `PATCH`. A
 * exclusão é de quem criou a tarefa ou do Administrador.
 */
@ApiTags('tasks')
@ApiCookieAuth('np_session')
@Controller('tasks')
export class TaskTasksController {
  constructor(private readonly detail: TaskDetailService) {}

  @Get(':id')
  @ApiOperation({
    summary: 'Tarefa completa',
    description:
      'Campos, responsável, participantes, etiquetas, subtarefas e progresso numa resposta só.',
  })
  @ApiResponse({ status: 200, description: 'Tarefa completa.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  @ApiResponse({ status: 404, description: '`TASK_NOT_FOUND`.' })
  get(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.detail.get(user, id);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Edita a tarefa e/ou a move',
    description:
      'Aceita os campos do painel e a coluna/posição. A conclusão acompanha a coluna de concluído.',
  })
  @ApiResponse({ status: 200, description: 'Tarefa atualizada.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  @ApiResponse({
    status: 404,
    description: '`TASK_NOT_FOUND` ou `TASK_COLUMN_NOT_FOUND`.',
  })
  @ApiResponse({
    status: 422,
    description: '`INVALID_USERS` — o responsável não é membro da página.',
  })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateTaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.detail.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Exclui a tarefa',
    description: 'Só quem criou a tarefa ou o Administrador.',
  })
  @ApiResponse({ status: 200, description: 'Tarefa excluída.' })
  @ApiResponse({
    status: 403,
    description: 'Não é quem criou nem Administrador.',
  })
  @ApiResponse({ status: 404, description: '`TASK_NOT_FOUND`.' })
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.detail.remove(user, id);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Desfaz a exclusão da tarefa',
    description:
      'Devolve a tarefa ao quadro com subtarefas, comentários, etiquetas, participantes e lembretes. Mesma permissão da exclusão.',
  })
  @ApiResponse({ status: 200, description: 'Tarefa restaurada.' })
  @ApiResponse({
    status: 403,
    description: 'Não é quem criou nem Administrador.',
  })
  @ApiResponse({ status: 404, description: '`TASK_NOT_FOUND`.' })
  restore(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.detail.restore(user, id);
  }

  @Post(':id/participants')
  @ApiOperation({
    summary: 'Adiciona participante à tarefa',
    description: 'Só membro da página; repetir não duplica.',
  })
  @ApiResponse({ status: 201, description: 'Participantes da tarefa.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  @ApiResponse({ status: 404, description: '`TASK_NOT_FOUND`.' })
  @ApiResponse({
    status: 422,
    description: '`INVALID_USERS` — a pessoa não é membro da página.',
  })
  addParticipant(
    @Param('id') id: string,
    @Body() dto: AddTaskParticipantDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.detail.addParticipant(user, id, dto);
  }

  @Delete(':id/participants/:userId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove participante da tarefa' })
  @ApiResponse({ status: 200, description: 'Participante removido.' })
  @ApiResponse({ status: 404, description: '`TASK_PARTICIPANT_NOT_FOUND`.' })
  removeParticipant(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.detail.removeParticipant(user, id, userId);
  }

  @Post(':id/labels')
  @ApiOperation({
    summary: 'Vincula uma etiqueta da página à tarefa',
    description: 'Repetir não duplica.',
  })
  @ApiResponse({ status: 201, description: 'Etiquetas da tarefa.' })
  @ApiResponse({ status: 404, description: '`TASK_LABEL_NOT_FOUND`.' })
  linkLabel(
    @Param('id') id: string,
    @Body() dto: LinkTaskLabelDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.detail.linkLabel(user, id, dto);
  }

  @Delete(':id/labels/:labelId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Desvincula a etiqueta da tarefa' })
  @ApiResponse({ status: 200, description: 'Etiqueta desvinculada.' })
  @ApiResponse({ status: 404, description: '`TASK_LABEL_NOT_FOUND`.' })
  unlinkLabel(
    @Param('id') id: string,
    @Param('labelId') labelId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.detail.unlinkLabel(user, id, labelId);
  }
}
