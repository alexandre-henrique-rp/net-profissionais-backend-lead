import { Injectable } from '@nestjs/common';
import { type Observable, Subject, filter } from 'rxjs';

/** Tipos de evento que viajam no tempo real. */
export type RealtimeEventType =
  | 'notification'
  | 'agenda.changed'
  | 'pipeline.changed'
  | 'lead.task.changed'
  | 'tasks.changed';

/** Evento publicado no barramento. */
export interface RealtimeEvent {
  tenantId: string;
  /** Quando preenchido, só **esta** pessoa recebe (evento pessoal). */
  userId?: string;
  type: RealtimeEventType;
  payload: unknown;
}

/**
 * Barramento de tempo real (ADR-008).
 *
 * O mesmo desenho do `PipelineEventsService`: um `Subject` filtrado por tenant
 * (e por pessoa, quando o evento é pessoal). O gateway SSE só assina o stream —
 * nenhum outro serviço precisa saber que o transporte é SSE.
 */
@Injectable()
export class RealtimeEventsService {
  private readonly events = new Subject<RealtimeEvent>();

  /** Publica um evento para os assinantes do tenant (e da pessoa, se houver). */
  emit(event: RealtimeEvent): void {
    this.events.next(event);
  }

  /** Fluxo isolado por tenant — e por pessoa, quando o evento é pessoal. */
  stream(tenantId: string, userId?: string): Observable<RealtimeEvent> {
    return this.events.pipe(
      filter(
        (event) =>
          event.tenantId === tenantId &&
          (!event.userId || !userId || event.userId === userId),
      ),
    );
  }
}
