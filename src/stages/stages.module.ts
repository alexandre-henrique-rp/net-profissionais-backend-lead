import { Module } from '@nestjs/common';
import { StagesController } from './stages.controller.js';
import { StagesService } from './stages.service.js';

/**
 * Colunas do Kanban — board pessoal do vendedor e padrão da corporação.
 *
 * Exporta o `StagesService` para que o funil monte as colunas do board de quem
 * está vendo (a Lista do Administrador agrupa pelo código canônico).
 */
@Module({
  controllers: [StagesController],
  providers: [StagesService],
  exports: [StagesService],
})
export class StagesModule {}
