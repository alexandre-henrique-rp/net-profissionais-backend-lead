import { Module } from '@nestjs/common';
import { PushController } from './push.controller.js';
import { PUSH_SENDER, PushService, createWebPushSender } from './push.service.js';

/**
 * Aviso no aparelho (Web Push).
 *
 * O remetente (`PUSH_SENDER`) é injetável: em produção é a biblioteca
 * `web-push`; no teste, um dublê que não toca a rede.
 */
@Module({
  controllers: [PushController],
  providers: [
    PushService,
    { provide: PUSH_SENDER, useFactory: () => createWebPushSender() },
  ],
  exports: [PushService],
})
export class PushModule {}
