import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { Roles } from '../common/auth/roles.decorator.js';
import { CreateTimelineNoteDto } from './dto/create-timeline-note.dto.js';
import { UpdateLeadDto } from './dto/update-lead.dto.js';
import { UnlinkLeadDto } from './dto/unlink-lead.dto.js';
import { UpdateTimelineNoteDto } from './dto/update-timeline-note.dto.js';
import type {
  LeadDetailResponse,
  TimelineNoteResponse,
} from './lead-detail.mapper.js';
import { LeadDetailService } from './lead-detail.service.js';

/**
 * Ficha completa do lead — gaveta lateral `Drawer 01` do Penpot.
 *
 * Divide o prefixo `/leads` com os módulos de Pool (`/leads/pool*`,
 * `/leads/manual`) e do funil (`/leads/pipeline`, `/leads/:id/stage`). A rota
 * `GET /leads/:id` é a mais genérica do prefixo: **o `LeadDetailModule` precisa
 * ser registrado depois de `LeadsModule` e `PipelineModule` no `AppModule`**,
 * senão `/leads/pool` e `/leads/pipeline` seriam capturadas por `:id`.
 */
@ApiTags('lead-detail')
@ApiCookieAuth('np_session')
@Controller('leads')
export class LeadDetailController {
  constructor(private readonly leadDetail: LeadDetailService) {}

  @Get(':id')
  @Roles('ADMIN', 'CAPTADOR', 'VENDEDOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Ficha completa do lead (3 abas da gaveta)',
    description:
      'Linha do tempo (100 notas mais recentes), contatos com link de WhatsApp Web e dados fiscais da Receita. `:id` é o id do `TenantLead`.',
  })
  @ApiParam({
    name: 'id',
    description: 'Id do `TenantLead` (a oportunidade na corporação).',
  })
  @ApiResponse({ status: 200, description: 'Ficha do lead com as 3 abas.' })
  @ApiResponse({ status: 401, description: 'Sessão ausente ou expirada.' })
  @ApiResponse({
    status: 403,
    description: '`FORBIDDEN` — lead de outro vendedor.',
  })
  @ApiResponse({ status: 404, description: '`LEAD_NOT_FOUND`.' })
  async findOne(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<LeadDetailResponse> {
    return this.leadDetail.getDetail(id, user);
  }

  @Patch(':id')
  @Roles('ADMIN', 'VENDEDOR')
  @ApiOperation({
    summary: 'Edita os dados do lead (ficha do vendedor)',
    description:
      'Atualiza os campos fiscais e de endereço do lead, os contatos e as datas especiais do tenant. O CNPJ/CPF é imutável. Controle de concorrência pelo campo `version`; lead de outro vendedor responde 403.',
  })
  @ApiResponse({ status: 200, description: 'Ficha atualizada do lead.' })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — documento no corpo ou campo inválido.',
  })
  @ApiResponse({
    status: 403,
    description: '`FORBIDDEN` — lead de outro vendedor.',
  })
  @ApiResponse({ status: 404, description: '`LEAD_NOT_FOUND`.' })
  @ApiResponse({
    status: 409,
    description: '`VERSION_CONFLICT` — a ficha mudou em outra aba.',
  })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateLeadDto,
    @CurrentUser() user: AuthUser,
  ): Promise<LeadDetailResponse> {
    return this.leadDetail.updateLead(id, user, dto);
  }

  @Post(':id/timeline-notes')
  @HttpCode(201)
  @Roles('ADMIN', 'CAPTADOR', 'VENDEDOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Registra uma nota/interação na linha do tempo',
    description:
      'Grava a nota e atualiza `lastContactAt` na mesma transação — é o que zera o alerta de lead parado há mais de 48h.',
  })
  @ApiParam({ name: 'id', description: 'Id do `TenantLead`.' })
  @ApiResponse({ status: 201, description: 'Nota criada.' })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — corpo inválido.',
  })
  @ApiResponse({ status: 401, description: 'Sessão ausente ou expirada.' })
  @ApiResponse({
    status: 403,
    description: '`FORBIDDEN` — lead de outro vendedor.',
  })
  @ApiResponse({ status: 404, description: '`LEAD_NOT_FOUND`.' })
  async createTimelineNote(
    @Param('id') id: string,
    @Body() dto: CreateTimelineNoteDto,
    @CurrentUser() user: AuthUser,
  ): Promise<TimelineNoteResponse> {
    return this.leadDetail.createTimelineNote(id, user, dto);
  }

  @Patch(':id/timeline-notes/:noteId')
  @Roles('ADMIN', 'VENDEDOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Edita o texto de uma anotação da linha do tempo',
    description:
      'Só o **autor** da anotação (ou o Administrador) edita. A edição grava a marca "editado em DD/MM" e **não** conta como novo contato: o alerta de lead parado continua valendo.',
  })
  @ApiParam({ name: 'id', description: 'Id do `TenantLead`.' })
  @ApiParam({ name: 'noteId', description: 'Id da anotação.' })
  @ApiResponse({ status: 200, description: 'Anotação editada.' })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — corpo vazio.',
  })
  @ApiResponse({ status: 401, description: 'Sessão ausente ou expirada.' })
  @ApiResponse({
    status: 403,
    description: '`FORBIDDEN` — a anotação é de outra pessoa.',
  })
  @ApiResponse({
    status: 404,
    description: '`LEAD_NOT_FOUND` / `TIMELINE_NOTE_NOT_FOUND`.',
  })
  async updateTimelineNote(
    @Param('id') id: string,
    @Param('noteId') noteId: string,
    @Body() dto: UpdateTimelineNoteDto,
    @CurrentUser() user: AuthUser,
  ): Promise<TimelineNoteResponse> {
    return this.leadDetail.updateTimelineNote(id, noteId, user, dto);
  }

  @Post(':id/unlink')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR')
  @ApiOperation({
    summary: 'Desvincula o lead e o devolve ao Pool',
    description:
      'Volta o card para `RETURNED_TO_POOL`, limpa o responsável, incrementa `version` e registra a devolução na linha do tempo.',
  })
  @ApiParam({ name: 'id', description: 'Id do `TenantLead`.' })
  @ApiResponse({
    status: 200,
    description: 'Lead devolvido ao Pool (ficha atualizada).',
  })
  @ApiResponse({ status: 401, description: 'Sessão ausente ou expirada.' })
  @ApiResponse({
    status: 403,
    description: '`FORBIDDEN` — não é o responsável nem Administrador.',
  })
  @ApiResponse({ status: 404, description: '`LEAD_NOT_FOUND`.' })
  async unlink(
    @Param('id') id: string,
    @Body() dto: UnlinkLeadDto,
    @CurrentUser() user: AuthUser,
  ): Promise<LeadDetailResponse> {
    return this.leadDetail.unlink(id, user, dto);
  }
}
