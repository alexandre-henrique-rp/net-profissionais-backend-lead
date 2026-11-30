import { Logger } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import {
  AgendaRemindersService,
  type ReminderScanResult,
} from './agenda-reminders.service.js';

/**
 * Fila dos lembretes da agenda.
 *
 * Nome próprio (ADR-008): a fila de enriquecimento de lead é da captação —
 * misturar os dois workloads faria um backlog de enriquecimento atrasar os
 * lembretes de reunião.
 *
 * **Sem dois-pontos no nome**: o BullMQ usa o nome da fila como prefixo de
 * chave no Redis e rejeita `:` (`Queue name cannot contain :`). Por isso a
 * fila é `agenda-reminders` e não `queue:agenda-reminders`.
 */
export const AGENDA_REMINDERS_QUEUE = 'agenda-reminders';

/**
 * Processor da fila de lembretes.
 *
 * O trabalho pesado (quem dispara, para quem e como faz a dedup) está no
 * `AgendaRemindersService` — aqui só entra o job na fila.
 */
@Processor(AGENDA_REMINDERS_QUEUE)
export class AgendaRemindersProcessor extends WorkerHost {
  private readonly logger = new Logger(AgendaRemindersProcessor.name);

  constructor(private readonly reminders: AgendaRemindersService) {
    super();
  }

  async process(_job: Job): Promise<ReminderScanResult> {
    return this.reminders.scan();
  }

  /**
   * Erro do worker (Redis fora do ar, por exemplo).
   *
   * O `Worker` do BullMQ emite `error` — e um `error` sem ouvinte derruba o
   * processo. Este ouvinte mantém a API no ar quando a fila não está.
   */
  @OnWorkerEvent('error')
  onWorkerError(error: Error): void {
    this.logger.error(`Fila de lembretes indisponível: ${error.message}`);
  }
}
