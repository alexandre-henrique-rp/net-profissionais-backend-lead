import { Module } from '@nestjs/common';
import { TaskAccessController } from './task-access.controller.js';
import { TaskAccessService } from './task-access.service.js';
import { TaskBoardController } from './task-board.controller.js';
import { TaskBoardService } from './task-board.service.js';
import { TaskColumnsController } from './task-columns.controller.js';
import { TaskColumnsService } from './task-columns.service.js';
import { TaskDetailService } from './task-detail.service.js';
import { TaskLabelsController } from './task-labels.controller.js';
import { TaskLabelsService } from './task-labels.service.js';
import { TaskPagesController } from './task-pages.controller.js';
import { TaskPagesService } from './task-pages.service.js';
import { TaskSubtasksController } from './task-subtasks.controller.js';
import { TaskSubtasksService } from './task-subtasks.service.js';
import { TaskTasksController } from './task-tasks.controller.js';

/**
 * Módulo Tarefas (Módulo 08).
 *
 * Etapa 2: acesso ao módulo e páginas com membros. Etapa 4: colunas, quadro e
 * tarefas. Etapa 5: painel da tarefa, subtarefas e etiquetas. Os serviços são
 * exportados para as etapas seguintes (comentários, lembretes e pesquisa)
 * reaproveitarem as regras de acesso.
 *
 * A ordem dos controllers importa: `GET /tasks/access` precisa ser registrado
 * antes de `GET /tasks/:id`, senão o parâmetro engoliria o literal.
 */
@Module({
  controllers: [
    TaskAccessController,
    TaskPagesController,
    TaskColumnsController,
    TaskBoardController,
    TaskLabelsController,
    TaskSubtasksController,
    TaskTasksController,
  ],
  providers: [
    TaskAccessService,
    TaskPagesService,
    TaskColumnsService,
    TaskBoardService,
    TaskDetailService,
    TaskSubtasksService,
    TaskLabelsService,
  ],
  exports: [
    TaskAccessService,
    TaskPagesService,
    TaskColumnsService,
    TaskBoardService,
    TaskDetailService,
    TaskSubtasksService,
    TaskLabelsService,
  ],
})
export class TasksModule {}
