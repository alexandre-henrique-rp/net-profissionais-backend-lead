import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { env } from '../config/env.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { AgendaController } from './agenda.controller.js';
import {
  AgendaRemindersProcessor,
  AGENDA_REMINDERS_QUEUE,
} from './agenda-reminders.processor.js';
import { AgendaRemindersScheduler } from './agenda-reminders.scheduler.js';
import { AgendaRemindersService } from './agenda-reminders.service.js';
import { AgendaExtrasService } from './agenda-extras.service.js';
import { AgendaNotificationsService } from './agenda-notifications.service.js';
import { AgendaService } from './agenda.service.js';

/**
 * Agenda compartilhada do time (Módulo 07).
 *
 * O `AgendaService` atribui a cor do colaborador (paleta fixa, sem repetir no
 * tenant) — por isso o módulo do funil pode consumir a mesma regra sem
 * duplicar a lógica.
 *
 * A fila de lembretes (`queue:agenda-reminders`) é registrada aqui: é a
 * agenda que gera os avisos de reunião.
 */
@Module({
  imports: [
    BullModule.forRoot({ connection: { url: env().REDIS_URL } }),
    BullModule.registerQueue({ name: AGENDA_REMINDERS_QUEUE }),
    NotificationsModule,
    RealtimeModule,
  ],
  controllers: [AgendaController],
  providers: [
    AgendaService,
    AgendaExtrasService,
    AgendaNotificationsService,
    AgendaRemindersService,
    AgendaRemindersProcessor,
    AgendaRemindersScheduler,
  ],
  exports: [
    AgendaService,
    AgendaExtrasService,
    AgendaNotificationsService,
    AgendaRemindersService,
  ],
})
export class AgendaModule {}
