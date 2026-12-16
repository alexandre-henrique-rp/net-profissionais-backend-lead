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
import { Roles } from '../common/auth/roles.decorator.js';
import {
  AddTaskPageMembersDto,
  CreateTaskPageDto,
  UpdateTaskPageDto,
} from './dto/task-page.dto.js';
import { TaskPagesService } from './task-pages.service.js';

/**
 * Páginas de tarefas e membros.
 *
 * Ler é de quem é membro (o Admin vê todas); criar, editar, excluir e escolher
 * membros é só do Administrador. O board, as colunas e as tarefas entram nas
 * etapas seguintes.
 */
@ApiTags('tasks')
@ApiCookieAuth('np_session')
@Controller('tasks/pages')
export class TaskPagesController {
  constructor(private readonly pages: TaskPagesService) {}

  @Get()
  @ApiOperation({
    summary: 'Páginas de tarefas que a pessoa pode abrir',
    description:
      'O Administrador vê todas; os demais veem só as páginas de que são membros.',
  })
  @ApiResponse({ status: 200, description: 'Lista de páginas.' })
  @ApiResponse({ status: 403, description: 'Sem acesso ao módulo Tarefas.' })
  list(@CurrentUser() user: AuthUser) {
    return this.pages.list(user);
  }

  @Post()
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Cria uma página de tarefas (Administrador)' })
  @ApiResponse({ status: 201, description: 'Página criada.' })
  @ApiResponse({ status: 403, description: 'Somente o Administrador.' })
  create(@Body() dto: CreateTaskPageDto, @CurrentUser() user: AuthUser) {
    return this.pages.create(user, dto);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Edita uma página de tarefas (Administrador)' })
  @ApiResponse({ status: 200, description: 'Página atualizada.' })
  @ApiResponse({ status: 403, description: 'Somente o Administrador.' })
  @ApiResponse({ status: 404, description: '`TASK_PAGE_NOT_FOUND`.' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateTaskPageDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.pages.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(200)
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Exclui uma página de tarefas (Administrador)',
    description: 'Colunas, tarefas, membros e etiquetas da página vão junto.',
  })
  @ApiResponse({ status: 200, description: 'Página excluída.' })
  @ApiResponse({ status: 403, description: 'Somente o Administrador.' })
  @ApiResponse({ status: 404, description: '`TASK_PAGE_NOT_FOUND`.' })
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.pages.remove(user, id);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Desfaz a exclusão de uma página de tarefas (Administrador)',
    description:
      'A página volta ao menu com as colunas, tarefas, membros e etiquetas que ela tinha.',
  })
  @ApiResponse({ status: 200, description: 'Página restaurada.' })
  @ApiResponse({ status: 403, description: 'Somente o Administrador.' })
  @ApiResponse({ status: 404, description: '`TASK_PAGE_NOT_FOUND`.' })
  restore(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.pages.restore(user, id);
  }

  @Get(':id/members')
  @ApiOperation({ summary: 'Membros de uma página de tarefas' })
  @ApiResponse({ status: 200, description: 'Lista de membros.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  @ApiResponse({ status: 404, description: '`TASK_PAGE_NOT_FOUND`.' })
  listMembers(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.pages.listMembers(user, id);
  }

  @Post(':id/members')
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Adiciona membros à página (Administrador)',
    description:
      'Idempotente: repetir não duplica nem erra. Concede automaticamente acesso ao módulo Tarefas para colaboradores ativos que ainda não o têm.',
  })
  @ApiResponse({ status: 201, description: 'Membros adicionados.' })
  @ApiResponse({ status: 403, description: 'Somente o Administrador.' })
  @ApiResponse({ status: 404, description: '`TASK_PAGE_NOT_FOUND`.' })
  @ApiResponse({
    status: 422,
    description: '`INVALID_USERS` — pessoa inativa ou de outra corporação.',
  })
  addMembers(
    @Param('id') id: string,
    @Body() dto: AddTaskPageMembersDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.pages.addMembers(user, id, dto);
  }

  @Delete(':id/members/:userId')
  @HttpCode(200)
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Remove um membro da página (Administrador)' })
  @ApiResponse({ status: 200, description: 'Membro removido.' })
  @ApiResponse({ status: 403, description: 'Somente o Administrador.' })
  @ApiResponse({
    status: 404,
    description: '`TASK_PAGE_NOT_FOUND` ou `TASK_PAGE_MEMBER_NOT_FOUND`.',
  })
  removeMember(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.pages.removeMember(user, id, userId);
  }
}
