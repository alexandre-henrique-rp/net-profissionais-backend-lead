import { Module } from '@nestjs/common';
import { PushModule } from '../push/push.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import {
  LeadTasksController,
  NotificationsController,
} from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

/**
 * Central de notificações (sino) e alertas de lead.
 *
 * Publica no barramento de tempo real (`RealtimeEventsService`) sempre que
 * uma notificação nasce — assim a notificação chega no sino **e** no fluxo
 * SSE da própria pessoa. O `PushModule` faz o mesmo aviso chegar no aparelho.
 */
@Module({
  imports: [RealtimeModule, PushModule],
  controllers: [NotificationsController, LeadTasksController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
