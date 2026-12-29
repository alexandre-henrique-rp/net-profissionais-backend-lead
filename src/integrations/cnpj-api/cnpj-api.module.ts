import { Module } from '@nestjs/common';
import { CnpjApiClient } from './cnpj-api.client.js';
import { CnpjCaptureController } from './cnpj-capture.controller.js';
import { CnpjCaptureService } from './cnpj-capture.service.js';

/**
 * Módulo de integração com a API própria de CNPJ (`https://cnpj.kingdevtec.com`).
 *
 * `PrismaService` e `RedisService` vêm de módulos globais.
 */
@Module({
  controllers: [CnpjCaptureController],
  providers: [CnpjApiClient, CnpjCaptureService],
  exports: [CnpjApiClient, CnpjCaptureService],
})
export class CnpjApiModule {}
