import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { TRASH_PURGE_QUEUE } from './trash-purge.processor.js';

/** Identificador do agendamento repetitivo dentro da fila. */
const SCHEDULER_ID = 'trash-purge-scan';

/** Intervalo da varredura: 1 dia. */
const INTERVALO_MS = 24 * 60 * 60 * 1000;

/**
 * Agenda a limpeza diária da lixeira.
 *
 * O registro acontece na subida do módulo. Se o Redis estiver fora do ar, a
 * API continua no ar e a tentativa se repete a cada hora até dar certo — a
 * limpeza não é crítica para o uso, só para o espaço e o dado pessoal.
 */
@Injectable()
export class TrashPurgeScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TrashPurgeScheduler.name);
  private retentativa: ReturnType<typeof setTimeout> | undefined;

  constructor(
    @InjectQueue(TRASH_PURGE_QUEUE)
    private readonly queue: Queue,
  ) {}

  onModuleInit(): void {
    void this.registrar();
  }

  onModuleDestroy(): void {
    if (this.retentativa) {
      clearTimeout(this.retentativa);
    }
  }

  private async registrar(): Promise<void> {
    try {
      await this.queue.upsertJobScheduler(
        SCHEDULER_ID,
        { every: INTERVALO_MS },
        { name: 'scan' },
      );
      this.logger.log('Job de limpeza da lixeira registrado (a cada dia)');
    } catch (error) {
      const mensagem = error instanceof Error ? error.message : String(error);

      this.logger.warn(
        `Não foi possível registrar o job de limpeza (${mensagem}). Nova tentativa em 1 hora.`,
      );

      this.retentativa = setTimeout(
        () => {
          void this.registrar();
        },
        60 * 60 * 1000,
      );
    }
  }
}
