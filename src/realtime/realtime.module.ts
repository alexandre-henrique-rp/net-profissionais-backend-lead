import { Module } from '@nestjs/common';
import { RealtimeController } from './realtime.controller.js';
import { RealtimeEventsService } from './realtime-events.service.js';

/**
 * Tempo real do tenant (ADR-008).
 *
 * Transporte: **SSE** (`GET /events`), autenticado pelo cookie `np_session`.
 * O barramento (`RealtimeEventsService`) é exportado para que os módulos de
 * domínio publiquem eventos sem conhecer o transporte.
 *
 * O módulo **não** importa o `PipelineModule`: quem assina o barramento do
 * funil é a ponte, que mora no próprio módulo do funil (o barramento precisa
 * ser a mesma instância que o `PipelineService` publica).
 */
@Module({
  controllers: [RealtimeController],
  providers: [RealtimeEventsService],
  exports: [RealtimeEventsService],
})
export class RealtimeModule {}
