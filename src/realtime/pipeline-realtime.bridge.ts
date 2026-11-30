import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { PipelineEventsService } from '../pipeline/pipeline-events.service.js';
import { RealtimeEventsService } from './realtime-events.service.js';

/**
 * Ponte entre o barramento do funil e o barramento de tempo real.
 *
 * O `PipelineEventsService` já existia (movimentação de card no Kanban) e o
 * `RealtimeEventsService` é o barramento único do SSE — ADR-008 diz que o
 * segundo **junta** os barramentos existentes, então ninguém precisa saber
 * que existe transporte de tempo real.
 *
 * O `pipeline.changed` carrega o card que se moveu: o outro usuário só
 * precisa invalidar a consulta do funil para a tela se atualizar.
 */
@Injectable()
export class PipelineRealtimeBridge implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PipelineRealtimeBridge.name);
  private readonly inscricao = { unsubscribe: () => {} };

  constructor(
    private readonly pipelineEvents: PipelineEventsService,
    private readonly realtime: RealtimeEventsService,
  ) {}

  onModuleInit(): void {
    this.inscricao.unsubscribe();

    const assinatura = this.pipelineEvents.all().subscribe((event) => {
      this.realtime.emit({
        tenantId: event.tenantId,
        type: 'pipeline.changed',
        payload: {
          tenant_lead_id: event.tenantLeadId,
          stage_id: event.stageId,
          moved_by: event.movedBy,
        },
      });
    });

    this.inscricao.unsubscribe = () => assinatura.unsubscribe();
    this.logger.log('Ponte do funil conectada ao barramento de tempo real');
  }

  onModuleDestroy(): void {
    this.inscricao.unsubscribe();
  }
}
