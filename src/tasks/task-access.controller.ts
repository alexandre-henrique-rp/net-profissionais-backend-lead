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
import { Roles } from '../common/auth/roles.decorator.js';
import { GrantTaskAccessDto } from './dto/task-access.dto.js';
import { TaskAccessService } from './task-access.service.js';

/**
 * Acesso ao módulo Tarefas — quem enxerga o menu "Tarefa".
 *
 * `GET /tasks/access/me` é de qualquer pessoa autenticada (é a sidebar que
 * pergunta); as outras três rotas são do Administrador.
 */
@ApiTags('tasks')
@ApiCookieAuth('np_session')
@Controller('tasks/access')
export class TaskAccessController {
  constructor(private readonly access: TaskAccessService) {}

  @Get('me')
  @ApiOperation({
    summary: 'Diz se a pessoa autenticada tem acesso ao módulo Tarefas',
    description:
      'É o que a sidebar usa para mostrar ou esconder o menu "Tarefa". Responde 200 mesmo sem acesso.',
  })
  @ApiResponse({ status: 200, description: '`{ has_access }`.' })
  myAccess(@CurrentUser() user: AuthUser) {
    return this.access.myAccess(user);
  }

  @Get()
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Quem tem acesso ao módulo Tarefas' })
  @ApiResponse({ status: 200, description: 'Lista de acessos.' })
  @ApiResponse({ status: 403, description: 'Somente o Administrador.' })
  list(@CurrentUser() user: AuthUser) {
    return this.access.list(user);
  }

  @Post()
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Concede acesso ao módulo Tarefas',
    description: 'Idempotente: conceder de novo não duplica nem erra.',
  })
  @ApiResponse({ status: 201, description: 'Acesso concedido.' })
  @ApiResponse({ status: 403, description: 'Somente o Administrador.' })
  @ApiResponse({
    status: 422,
    description: '`INVALID_USERS` — pessoa inativa ou de outra corporação.',
  })
  grant(@Body() dto: GrantTaskAccessDto, @CurrentUser() user: AuthUser) {
    return this.access.grant(user, dto);
  }

  @Delete(':userId')
  @HttpCode(200)
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Revoga o acesso ao módulo Tarefas',
    description:
      'Remove também os vínculos de membro da pessoa nas páginas da corporação.',
  })
  @ApiResponse({ status: 200, description: 'Acesso revogado.' })
  @ApiResponse({ status: 403, description: 'Somente o Administrador.' })
  @ApiResponse({ status: 404, description: '`TASK_ACCESS_NOT_FOUND`.' })
  revoke(@Param('userId') userId: string, @CurrentUser() user: AuthUser) {
    return this.access.revoke(user, userId);
  }
}
