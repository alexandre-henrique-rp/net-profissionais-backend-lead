import { Module } from '@nestjs/common';
import { CnpjApiModule } from '../cnpj-api/cnpj-api.module.js';
import { BrasilApiController } from './brasilapi.controller.js';
import { BrasilApiService } from './brasilapi.service.js';

/**
 * Integração com a BrasilAPI (consulta de CNPJ).
 *
 * Quando `CNPJ_API_CLIENT_ID`/`CNPJ_API_CLIENT_SECRET` estão definidos, a
 * consulta individual tenta primeiro a API própria (com cache ETag/304) e cai
 * para BrasilAPI → OpenCNPJ se ela falhar.
 */
@Module({
  imports: [CnpjApiModule],
  controllers: [BrasilApiController],
  providers: [BrasilApiService],
  exports: [BrasilApiService],
})
export class BrasilApiModule {}
