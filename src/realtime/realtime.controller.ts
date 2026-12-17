import { Controller, Get, Req, Res } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { Roles } from '../common/auth/roles.decorator.js';
import { RealtimeEventsService } from './realtime-events.service.js';

/**
 * Gateway de tempo real (ADR-008).
 *
 * Transporte: **SSE** (`text/event-stream`), não WebSocket — o fluxo é só
 * server→client (o cliente fala por `POST`/`PATCH` normais) e SSE passa pelo
 * Cloudflare Tunnel sem handshake.
 *
 * A autenticação é o **cookie `np_session`**: o `EventSource` do browser não
 * manda header customizado, então a sessão é o único canal possível.
 */
@ApiTags('realtime')
@ApiCookieAuth('np_session')
@Controller()
export class RealtimeController {
  constructor(private readonly realtime: RealtimeEventsService) {}

  @Get('events')
  @Roles('ADMIN', 'VENDEDOR', 'CAPTADOR', 'FINANCEIRO')
  @ApiOperation({
    summary: 'Fluxo de eventos em tempo real (SSE)',
    description:
      'Mantém aberto um fluxo `text/event-stream` com os eventos do tenant. Eventos: `notification`, `agenda.changed`, `pipeline.changed`, `lead.task.changed`, `tasks.changed`.',
  })
  @ApiResponse({ status: 200, description: 'Fluxo de eventos.' })
  @ApiResponse({ status: 401, description: 'Sessão ausente ou expirada.' })
  events(
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
    @Res() response: Response,
  ): void {
    response.setHeader('Content-Type', 'text/event-stream');
    response.setHeader('Cache-Control', 'no-cache');
    response.setHeader('Connection', 'keep-alive');
    // O nginx do proxy não deve bufferizar o fluxo.
    response.setHeader('X-Accel-Buffering', 'no');
    response.flushHeaders?.();

    const inscricao = this.realtime
      .stream(user.tenantId, user.userId)
      .subscribe((event) => {
        response.write(
          `event: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`,
        );
      });

    // Comentário periódico: mantém a conexão viva em proxies que cortam
    // conexões ociosas.
    const batida = setInterval(() => {
      response.write(': ping\n\n');
    }, 25_000);

    const encerrar = () => {
      clearInterval(batida);
      inscricao.unsubscribe();
    };

    request.on('close', encerrar);
    response.on('close', encerrar);
  }
}
