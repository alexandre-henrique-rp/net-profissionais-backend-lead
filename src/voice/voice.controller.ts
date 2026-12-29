import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import type { AuthUser } from '../common/auth/auth.types.js';
import {
  ExecuteVoiceCommandDto,
  ParseVoiceCommandDto,
} from './dto/voice-command.dto.js';
import { VoiceService } from './voice.service.js';

/**
 * Endpoints de comando por voz (PWA Web Speech, Siri/Apple Shortcuts e Android).
 *
 * Aceitam autenticação tanto por cookie `np_session` quanto por
 * `Authorization: Bearer <token>` (já tratado globalmente pelo `JwtAuthGuard`).
 */
@ApiTags('voice')
@Controller('voice')
export class VoiceController {
  constructor(private readonly voice: VoiceService) {}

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
}
