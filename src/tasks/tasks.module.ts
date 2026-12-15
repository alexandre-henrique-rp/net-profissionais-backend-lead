import { Module } from '@nestjs/common';
import { TaskAccessController } from './task-access.controller.js';
import { TaskAccessService } from './task-access.service.js';
import { TaskPagesController } from './task-pages.controller.js';
import { TaskPagesService } from './task-pages.service.js';

/**
 * Módulo Tarefas (Módulo 08) — etapa 2: acesso ao módulo e páginas com membros.
 *
 * Exporta os dois serviços: o board (etapa 4) e o drawer (etapas 5 e 6) vão
 * reaproveitar `assertModuleAccess` e a leitura de página.
 */
@Module({
  controllers: [TaskAccessController, TaskPagesController],
  providers: [TaskAccessService, TaskPagesService],
  exports: [TaskAccessService, TaskPagesService],
})
export class TasksModule {}
