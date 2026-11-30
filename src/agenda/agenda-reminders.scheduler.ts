import {
  type OnModuleDestroy,
  type OnModuleInit,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { AGENDA_REMINDERS_QUEUE } from './agenda-reminders.processor.js';

/** Identificador do agendamento repetitivo dentro da fila. */
const SCHEDULER_ID = 'agenda-reminders-scan';

/** Intervalo da varredura: 1 minuto. */
const INTERVALO_MS = 60_000;

/**
 * Agenda o job repetitivo da varredura de lembretes.
 *
 * O registro acontece na subida do módulo: um job de 1 minuto que chama
 * `AgendaRemindersService.scan()`.
 *
 * Se o Redis estiver fora do ar na subida, o registro falha — mas a API
 * **continua no ar** (a sessão de Redis é a dependência dura, não a fila) e a
 * registration é refeita a cada minuto até dar certo.
 */
@Injectable()
export class AgendaRemindersScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AgendaRemindersScheduler.name);
  private retentativa: ReturnType<typeof setTimeout> | undefined;

  constructor(
    @InjectQueue(AGENDA_REMINDERS_QUEUE)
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
      this.logger.log('Job de lembretes registrado (a cada minuto)');
    } catch (error) {
      const mensagem = error instanceof Error ? error.message : String(error);

      this.logger.warn(
        `Não foi possível registrar o job de lembretes (${mensagem}). Nova tentativa em 1 minuto.`,
      );

      this.retentativa = setTimeout(() => {
        void this.registrar();
      }, INTERVALO_MS);
    }
  }
}
