import { Module } from '@nestjs/common';
import { TaskAccessController } from './task-access.controller.js';
import { TaskAccessService } from './task-access.service.js';
import { TaskBoardController } from './task-board.controller.js';
import { TaskBoardService } from './task-board.service.js';
import { TaskColumnsController } from './task-columns.controller.js';
import { TaskColumnsService } from './task-columns.service.js';
import { TaskPagesController } from './task-pages.controller.js';
import { TaskPagesService } from './task-pages.service.js';
import { TaskTasksController } from './task-tasks.controller.js';

/**
 * Módulo Tarefas (Módulo 08).
 *
 * Etapa 2: acesso ao módulo e páginas com membros. Etapa 4: colunas, quadro e
 * tarefas. Os serviços são exportados para as etapas seguintes (drawer,
 * lembretes e pesquisa) reaproveitarem as regras de acesso.
 */
@Module({
  controllers: [
    TaskAccessController,
    TaskPagesController,
    TaskColumnsController,
    TaskBoardController,
    TaskTasksController,
  ],
  providers: [
    TaskAccessService,
    TaskPagesService,
    TaskColumnsService,
    TaskBoardService,
  ],
  exports: [
    TaskAccessService,
    TaskPagesService,
    TaskColumnsService,
    TaskBoardService,
  ],
})
export class TasksModule {}
