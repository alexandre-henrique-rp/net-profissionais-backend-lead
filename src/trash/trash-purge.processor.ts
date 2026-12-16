import { Logger } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import {
  TrashPurgeService,
  type TrashPurgeResult,
} from './trash-purge.service.js';

/**
 * Fila da limpeza da lixeira.
 *
 * **Sem dois-pontos no nome**: o BullMQ usa o nome da fila como prefixo de
 * chave no Redis e rejeita `:`.
 */
export const TRASH_PURGE_QUEUE = 'trash-purge';

/**
 * Processor da limpeza.
 *
 * O trabalho está no `TrashPurgeService` — aqui só entra o job na fila.
 */
@Processor(TRASH_PURGE_QUEUE)
export class TrashPurgeProcessor extends WorkerHost {
  private readonly logger = new Logger(TrashPurgeProcessor.name);

  constructor(private readonly purge: TrashPurgeService) {
    super();
  }

  async process(_job: Job): Promise<TrashPurgeResult> {
    return this.purge.scan();
  }

  @OnWorkerEvent('error')
  onWorkerError(error: Error): void {
    this.logger.error(`Fila de limpeza indisponível: ${error.message}`);
  }
}
