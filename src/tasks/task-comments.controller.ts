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
import { MarkCommentsViewedDto } from '../common/dto/mark-comments-viewed.dto.js';
import {
  CreateTaskCommentDto,
  UpdateTaskCommentDto,
} from './dto/task-comment.dto.js';
import { TaskCommentsService } from './task-comments.service.js';

/**
 * Comentários da tarefa.
 *
 * Escreve quem está vinculado à tarefa (responsável, participantes, quem
 * criou) e o Administrador; os demais membros da página leem. A lista vem na
 * resposta de `GET /tasks/:id`.
 */
@ApiTags('tasks')
@ApiCookieAuth('np_session')
@Controller('tasks')
export class TaskCommentsController {
  constructor(private readonly comments: TaskCommentsService) {}

  @Post(':id/comments')
  @ApiOperation({ summary: 'Publica um comentário na tarefa' })
  @ApiResponse({ status: 201, description: 'Comentário publicado.' })
  @ApiResponse({
    status: 403,
    description: 'Não está vinculado à tarefa e não é Administrador.',
  })
  @ApiResponse({ status: 404, description: '`TASK_NOT_FOUND`.' })
  create(
    @Param('id') id: string,
    @Body() dto: CreateTaskCommentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comments.create(user, id, dto);
  }

  @Post(':id/comments/views')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Registra visualizações em lote por comentário da tarefa',
  })
  @ApiResponse({ status: 200, description: 'Visualizações atualizadas.' })
  markViewed(
    @Param('id') id: string,
    @Body() dto: MarkCommentsViewedDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comments.markViewed(user, id, dto);
  }

  @Patch(':id/comments/:commentId')
  @ApiOperation({ summary: 'Edita o próprio comentário' })
  @ApiResponse({ status: 200, description: 'Comentário editado.' })
  @ApiResponse({
    status: 403,
    description: 'Não é quem escreveu nem Administrador.',
  })
  @ApiResponse({ status: 404, description: '`TASK_COMMENT_NOT_FOUND`.' })
  update(
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @Body() dto: UpdateTaskCommentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comments.update(user, id, commentId, dto);
  }

  @Delete(':id/comments/:commentId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Exclui o próprio comentário' })
  @ApiResponse({ status: 200, description: 'Comentário excluído.' })
  @ApiResponse({
    status: 403,
    description: 'Não é quem escreveu nem Administrador.',
  })
  @ApiResponse({ status: 404, description: '`TASK_COMMENT_NOT_FOUND`.' })
  remove(
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comments.remove(user, id, commentId);
  }
}
