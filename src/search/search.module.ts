import { Module } from '@nestjs/common';
import { SearchController } from './search.controller.js';
import { SearchService } from './search.service.js';

/**
 * Busca geral (plano §6).
 *
 * Só leitura: não importa nenhum módulo de domínio — o escopo por papel é
 * aplicado aqui, na própria query, e o `PrismaService` é global.
 */
@Module({
  controllers: [SearchController],
  providers: [SearchService],
  exports: [SearchService],
})
export class SearchModule {}
