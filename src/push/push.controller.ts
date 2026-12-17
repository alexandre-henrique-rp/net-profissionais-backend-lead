import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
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
import { CreatePushSubscriptionDto } from './dto/push-subscription.dto.js';
import { PushService } from './push.service.js';

/**
 * Aviso no aparelho (Web Push).
 *
 * Cada pessoa registra os próprios aparelhos; o envio é sempre para os
 * aparelhos dela. A entrega fica registrada para que uma falha seja visível.
 */
@ApiTags('push')
@ApiCookieAuth('np_session')
@Controller('push')
export class PushController {
  constructor(private readonly push: PushService) {}

  @Get('vapid-public-key')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Chave pública de assinatura e se o envio está ligado',
    description:
      'Sem as chaves VAPID no ambiente, `enabled` volta `false` e `public_key` volta `null`.',
  })
  @ApiResponse({ status: 200, description: 'Chave pública e estado.' })
  publicKey() {
    return this.push.publicKey();
  }

  @Post('subscriptions')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Registra (ou atualiza) este aparelho' })
  @ApiResponse({ status: 201, description: 'Aparelho registrado.' })
  subscribe(
    @Body() dto: CreatePushSubscriptionDto,
    @CurrentUser() user: AuthUser,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.push.subscribe(user, dto, userAgent);
  }

  @Get('subscriptions')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Aparelhos da pessoa, com a última entrega de cada um',
  })
  @ApiResponse({ status: 200, description: 'Aparelhos.' })
  list(@CurrentUser() user: AuthUser) {
    return this.push.list(user);
  }

  @Delete('subscriptions/:id')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({ summary: 'Remove um aparelho da lista' })
  @ApiResponse({ status: 200, description: 'Aparelho removido.' })
  @ApiResponse({ status: 404, description: 'O aparelho não é da pessoa.' })
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.push.remove(user, id);
  }

  @Post('test')
  @HttpCode(200)
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Envia um aviso de teste e devolve o resultado por aparelho',
    description:
      'É o diagnóstico: o status HTTP e a mensagem do serviço de push voltam na resposta.',
  })
  @ApiResponse({ status: 200, description: 'Resultado por aparelho.' })
  @ApiResponse({ status: 503, description: 'Envio não configurado no servidor.' })
  test(@CurrentUser() user: AuthUser) {
    return this.push.sendTest(user);
  }
}
