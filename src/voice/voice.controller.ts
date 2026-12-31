import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import type { AuthUser } from '../common/auth/auth.types.js';
import { SkipEnvelope } from '../common/http/skip-envelope.decorator.js';
import {
  ExecuteVoiceCommandDto,
  ParseVoiceCommandDto,
} from './dto/voice-command.dto.js';
import { VoiceService } from './voice.service.js';

/**
 * Endpoints de integração com assistentes de voz (Siri / Apple Shortcuts,
 * Google Assistente, Copilot / Cortana) e PWA.
 *
 * Aceitam autenticação tanto por cookie `np_session` quanto por
 * `Authorization: Bearer <token>` (já tratado globalmente pelo `JwtAuthGuard`).
 */
@ApiTags('voice')
@Controller('voice')
export class VoiceController {
  constructor(private readonly voice: VoiceService) {}

  @Get('assistant-token')
  @ApiOperation({
    summary: 'Consulta se há chave de assistente (Siri/Google) ativa para o usuário',
  })
  @ApiResponse({ status: 200, description: 'Status da chave de conexão.' })
  getAssistantToken(@CurrentUser() user: AuthUser) {
    return this.voice.getAssistantTokenStatus(user);
  }

  @Post('assistant-token')
  @HttpCode(201)
  @ApiOperation({
    summary: 'Gera uma chave Bearer (365 dias) para Siri, Google Assistente e outros',
  })
  @ApiResponse({ status: 201, description: 'Chave criada (exibida uma única vez).' })
  generateAssistantToken(@CurrentUser() user: AuthUser) {
    return this.voice.generateAssistantToken(user);
  }

  @Delete('assistant-token')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Revoga a chave Bearer de assistentes do usuário autenticado',
  })
  @ApiResponse({ status: 200, description: 'Chave revogada.' })
  revokeAssistantToken(@CurrentUser() user: AuthUser) {
    return this.voice.revokeAssistantToken(user);
  }

  @Post('parse')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Interpreta uma frase falada em rascunho de tarefa ou agendamento',
  })
  @ApiResponse({ status: 200, description: 'Rascunho estruturado.' })
  parse(@Body() dto: ParseVoiceCommandDto) {
    return this.voice.parse(dto);
  }

  @Post('command')
  @HttpCode(201)
  @ApiOperation({
    summary: 'Cria uma tarefa ou agendamento a partir de comando por voz',
  })
  @ApiResponse({ status: 201, description: 'Tarefa ou agendamento criado.' })
  execute(@CurrentUser() user: AuthUser, @Body() dto: ExecuteVoiceCommandDto) {
    return this.voice.execute(user, dto);
  }

  @Post('command/plain')
  @HttpCode(200)
  @SkipEnvelope()
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @ApiOperation({
    summary:
      'Cria tarefa ou agendamento por voz e devolve confirmação em texto puro (ideal para Siri / HTTP Shortcuts)',
  })
  @ApiResponse({
    status: 200,
    description: 'Mensagem pronta para leitura em voz alta ou exibição direta.',
  })
  async executePlain(
    @CurrentUser() user: AuthUser,
    @Body() dto: ExecuteVoiceCommandDto,
  ): Promise<string> {
    const result = await this.voice.execute(user, dto);
    return result.message;
  }
}
