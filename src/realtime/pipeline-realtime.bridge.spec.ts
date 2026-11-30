import { PipelineEventsService } from '../pipeline/pipeline-events.service.js';
import { PipelineRealtimeBridge } from './pipeline-realtime.bridge.js';
import { RealtimeEventsService } from './realtime-events.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';

describe('Ponte do funil para o tempo real', () => {
  it('republica a movimentação do card no barramento @spec:AC-273', () => {
    const pipelineEvents = new PipelineEventsService();
    const realtime = new RealtimeEventsService();
    const bridge = new PipelineRealtimeBridge(pipelineEvents, realtime);

    bridge.onModuleInit();

    const recebidos: unknown[] = [];
    realtime.stream(TENANT_ID).subscribe((event) => recebidos.push(event));

    pipelineEvents.emit({
      tenantId: TENANT_ID,
      tenantLeadId: 'tl-1',
      stageId: 'stg-2',
      movedBy: 'user-1',
    });

    expect(recebidos).toHaveLength(1);
    expect(recebidos[0]).toMatchObject({
      type: 'pipeline.changed',
      payload: { tenant_lead_id: 'tl-1', stage_id: 'stg-2' },
    });

    bridge.onModuleDestroy();
  });
});
