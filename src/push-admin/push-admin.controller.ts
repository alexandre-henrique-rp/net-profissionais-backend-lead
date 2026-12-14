import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { Roles } from '../common/auth/roles.decorator.js';
import { SendPushDto } from './dto/send-push.dto.js';
import { PushAdminService } from './push-admin.service.js';

/**
 * Administração do aviso no aparelho — página `/push-admin.html`.
 *
 * Só o Administrador: a página é um arquivo estático, então a regra precisa
 * morar na API.
 */
@ApiTags('push-admin')
@ApiCookieAuth('np_session')
@Controller('push-admin')
export class PushAdminController {
  constructor(private readonly admin: PushAdminService) {}

  @Get('recipients')
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Pessoas ativas e os aparelhos de cada uma',
    description:
      '`can_receive` é `false` quando a pessoa não tem aparelho registrado.',
  })
  @ApiResponse({ status: 200, description: 'Destinatários.' })
  @ApiResponse({ status: 403, description: 'Só o Administrador lista.' })
  recipients(@CurrentUser() user: AuthUser) {
    return this.admin.recipients(user);
  }

  @Post('send')
  @HttpCode(200)
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Envia um aviso personalizado para uma pessoa',
    description:
      'Cria a notificação no sino e envia o aviso para os aparelhos dela; a resposta traz o resultado por aparelho.',
  })
  @ApiResponse({ status: 200, description: 'Notificação criada e envios.' })
  @ApiResponse({ status: 403, description: 'Só o Administrador envia.' })
  @ApiResponse({ status: 404, description: 'Pessoa fora da corporação.' })
  @ApiResponse({ status: 422, description: 'A pessoa não tem aparelho.' })
  send(@Body() dto: SendPushDto, @CurrentUser() user: AuthUser) {
    return this.admin.send(user, dto);
  }
}
