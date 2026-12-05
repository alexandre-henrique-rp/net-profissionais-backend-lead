import {
  Body,
  Controller,
  Delete,
  Get,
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
import { Roles } from '../common/auth/roles.decorator.js';
import {
  AgendaQueryDto,
  CreateAgendaEventDto,
  UpdateAgendaEventDto,
} from './dto/agenda-event.dto.js';
import { AgendaService } from './agenda.service.js';

/**
 * Agenda compartilhada do time.
 *
 * Todos os papéis veem a agenda da corporação; o evento é editado pelo dono
 * (ou pelo Administrador) — ADR-007.
 */
@ApiTags('agenda')
@ApiCookieAuth('np_session')
@Controller('agenda')
export class AgendaController {
  constructor(private readonly agenda: AgendaService) {}

  @Get()
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR')
  @ApiOperation({
    summary: 'Eventos da agenda no período',
    description:
      'Todos os usuários do tenant veem todos os eventos. Aceita `from`/`to` (ISO 8601) e `tenant_lead_id` para listar os eventos de um lead.',
  })
  @ApiResponse({ status: 200, description: 'Eventos do período.' })
  list(@Query() query: AgendaQueryDto, @CurrentUser() user: AuthUser) {
    return this.agenda.list(user, query);
  }

  @Get('people')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR')
  @ApiOperation({
    summary: 'Diretório do time com a cor de cada pessoa',
    description:
      'Atribui a cor de quem ainda não tem (primeira livre da paleta, sem repetir no tenant).',
  })
  @ApiResponse({ status: 200, description: 'Pessoas e cores.' })
  people(@CurrentUser() user: AuthUser) {
    return this.agenda.people(user);
  }

  @Post()
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR')
  @ApiOperation({
    summary: 'Cria um evento na agenda',
    description:
      'O dono é quem cria e o evento recebe a cor dele. `ends_at` precisa ser depois de `starts_at`.',
  })
  @ApiResponse({ status: 201, description: 'Evento criado.' })
  @ApiResponse({ status: 400, description: '`INVALID_RANGE` — fim antes do início.' })
  create(@Body() dto: CreateAgendaEventDto, @CurrentUser() user: AuthUser) {
    return this.agenda.create(user, dto);
  }

  @Patch(':id')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR')
  @ApiOperation({ summary: 'Edita um evento (dono ou Administrador)' })
  @ApiResponse({ status: 200, description: 'Evento atualizado.' })
  @ApiResponse({ status: 403, description: 'O evento é de outra pessoa.' })
  @ApiResponse({ status: 404, description: '`EVENT_NOT_FOUND`.' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateAgendaEventDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.agenda.update(user, id, dto);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR')
  @ApiOperation({
    summary: 'Marca o evento como concluído (dono ou Administrador)',
    description:
      'Grava `completed_at`. Chamar de novo mantém a data original.',
  })
  @ApiResponse({ status: 200, description: 'Evento concluído.' })
  @ApiResponse({ status: 403, description: 'O evento é de outra pessoa.' })
  @ApiResponse({ status: 404, description: '`EVENT_NOT_FOUND`.' })
  complete(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.agenda.complete(user, id);
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR')
  @ApiOperation({
    summary: 'Desfaz a conclusão do evento (dono ou Administrador)',
  })
  @ApiResponse({ status: 200, description: 'Evento reaberto.' })
  @ApiResponse({ status: 403, description: 'O evento é de outra pessoa.' })
  @ApiResponse({ status: 404, description: '`EVENT_NOT_FOUND`.' })
  reopen(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.agenda.reopen(user, id);
  }

  @Delete(':id')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR')
  @ApiOperation({ summary: 'Apaga um evento (dono ou Administrador)' })
  @ApiResponse({ status: 200, description: 'Evento apagado.' })
  @ApiResponse({ status: 403, description: 'O evento é de outra pessoa.' })
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.agenda.remove(user, id);
  }
}
