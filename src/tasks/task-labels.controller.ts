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
import {
  CreateTaskLabelDto,
  UpdateTaskLabelDto,
} from './dto/task-label.dto.js';
import { TaskLabelsService } from './task-labels.service.js';

/** Etiquetas (marcadores) da página de tarefas. */
@ApiTags('tasks')
@ApiCookieAuth('np_session')
@Controller('tasks')
export class TaskLabelsController {
  constructor(private readonly labels: TaskLabelsService) {}

  @Get('pages/:id/labels')
  @ApiOperation({ summary: 'Etiquetas da página' })
  @ApiResponse({ status: 200, description: 'Lista de etiquetas.' })
  @ApiResponse({
    status: 403,
    description: 'Sem acesso ao módulo ou não membro.',
  })
  list(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.labels.list(user, id);
  }

  @Post('pages/:id/labels')
  @ApiOperation({ summary: 'Cria uma etiqueta na página' })
  @ApiResponse({ status: 201, description: 'Etiqueta criada.' })
  @ApiResponse({
    status: 409,
    description: '`TASK_LABEL_NAME_IN_USE` — já existe com esse nome.',
  })
  create(
    @Param('id') id: string,
    @Body() dto: CreateTaskLabelDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.labels.create(user, id, dto);
  }

  @Patch('labels/:id')
  @ApiOperation({ summary: 'Renomeia ou troca a cor da etiqueta' })
  @ApiResponse({ status: 200, description: 'Etiqueta atualizada.' })
  @ApiResponse({ status: 404, description: '`TASK_LABEL_NOT_FOUND`.' })
  @ApiResponse({ status: 409, description: '`TASK_LABEL_NAME_IN_USE`.' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateTaskLabelDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.labels.update(user, id, dto);
  }

  @Delete('labels/:id')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Exclui a etiqueta',
    description: 'Os vínculos com as tarefas vão junto.',
  })
  @ApiResponse({ status: 200, description: 'Etiqueta excluída.' })
  @ApiResponse({ status: 404, description: '`TASK_LABEL_NOT_FOUND`.' })
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.labels.remove(user, id);
  }
}
