import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { env } from '../config/env.js';
import {
  TRASH_PURGE_QUEUE,
  TrashPurgeProcessor,
} from './trash-purge.processor.js';
import { TrashPurgeScheduler } from './trash-purge.scheduler.js';
import { TrashPurgeService } from './trash-purge.service.js';

/**
 * Limpeza da lixeira (itens excluídos há mais de 30 dias).
 *
 * Módulo próprio porque atravessa Tarefas e agenda: nenhum dos dois módulos
 * deveria conhecer a tabela do outro para apagar o que já passou do prazo.
 */
@Module({
  imports: [
    BullModule.forRoot({ connection: { url: env().REDIS_URL } }),
    BullModule.registerQueue({ name: TRASH_PURGE_QUEUE }),
  ],
  providers: [TrashPurgeService, TrashPurgeProcessor, TrashPurgeScheduler],
  exports: [TrashPurgeService],
})
export class TrashModule {}
