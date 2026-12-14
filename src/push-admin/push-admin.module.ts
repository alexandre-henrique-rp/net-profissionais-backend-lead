import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PushModule } from '../push/push.module.js';
import { PushAdminController } from './push-admin.controller.js';
import { PushAdminService } from './push-admin.service.js';

/**
 * Administração do aviso no aparelho.
 *
 * Junta os dois lados: `PushModule` (aparelhos e envio) e `NotificationsModule`
 * (a notificação do sino) — o módulo de notificações importa o de push, então
 * este módulo vem depois dele na árvore, sem ciclo.
 */
@Module({
  imports: [PushModule, NotificationsModule],
  controllers: [PushAdminController],
  providers: [PushAdminService],
})
export class PushAdminModule {}
