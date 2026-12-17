import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { PipelineRealtimeBridge } from '../realtime/pipeline-realtime.bridge.js';
import { StagesModule } from '../stages/stages.module.js';
import { PipelineController } from './pipeline.controller.js';
import { PipelineEventsService } from './pipeline-events.service.js';
import { PipelineService } from './pipeline.service.js';

/**
 * Funil de Vendas (Kanban, Lista e overlays de card).
 *
 * O `PipelineEventsService` é exportado para que a ponte do tempo real
 * (`PipelineRealtimeBridge`) assine o barramento sem precisar importar o
 * serviço do funil — e sem trocar o barramento por uma segunda instância.
 */
@Module({
  imports: [StagesModule, RealtimeModule, NotificationsModule],
  controllers: [PipelineController],
  providers: [PipelineService, PipelineEventsService, PipelineRealtimeBridge],
  exports: [PipelineService, PipelineEventsService],
})
export class PipelineModule {}
