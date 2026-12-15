import { Logger } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import {
  TaskRemindersService,
  type TaskReminderScanResult,
} from './task-reminders.service.js';

/**
 * Fila dos lembretes de tarefa.
 *
 * Fila própria, separada da agenda: um backlog de um lado não atrasa o outro.
 *
 * **Sem dois-pontos no nome**: o BullMQ usa o nome da fila como prefixo de
 * chave no Redis e rejeita `:` (`Queue name cannot contain :`).
 */
export const TASK_REMINDERS_QUEUE = 'task-reminders';

/**
 * Processor da fila de lembretes de tarefa.
 *
 * O trabalho pesado (quem dispara, para quem e como faz a dedup) está no
 * `TaskRemindersService` — aqui só entra o job na fila.
 */
@Processor(TASK_REMINDERS_QUEUE)
export class TaskRemindersProcessor extends WorkerHost {
  private readonly logger = new Logger(TaskRemindersProcessor.name);

  constructor(private readonly reminders: TaskRemindersService) {
    super();
  }

  async process(_job: Job): Promise<TaskReminderScanResult> {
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
    this.logger.error(
      `Fila de lembretes de tarefa indisponível: ${error.message}`,
    );
  }
}
