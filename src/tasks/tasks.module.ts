import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { env } from '../config/env.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { TaskAccessController } from './task-access.controller.js';
import { TaskAccessService } from './task-access.service.js';
import { TaskAttachmentsController } from './task-attachments.controller.js';
import { TaskAttachmentsService } from './task-attachments.service.js';
import { TaskBoardController } from './task-board.controller.js';
import { TaskBoardService } from './task-board.service.js';
import { TaskColumnsController } from './task-columns.controller.js';
import { TaskColumnsService } from './task-columns.service.js';
import { TaskCommentsController } from './task-comments.controller.js';
import { TaskCommentsService } from './task-comments.service.js';
import { TaskDetailService } from './task-detail.service.js';
import { TaskImportController } from './task-import.controller.js';
import { TaskImportService } from './task-import.service.js';
import { TaskLabelsController } from './task-labels.controller.js';
import { TaskLabelsService } from './task-labels.service.js';
import { TaskPagesController } from './task-pages.controller.js';
import { TaskPagesService } from './task-pages.service.js';
import {
  TaskRemindersProcessor,
  TASK_REMINDERS_QUEUE,
} from './task-reminders.processor.js';
import { TaskRemindersController } from './task-reminders.controller.js';
import { TaskRemindersScheduler } from './task-reminders.scheduler.js';
import { TaskRemindersService } from './task-reminders.service.js';
import { TaskSubtasksController } from './task-subtasks.controller.js';
import { TaskSubtasksService } from './task-subtasks.service.js';
import { TaskTasksController } from './task-tasks.controller.js';
import { TaskViewsController } from './task-views.controller.js';
import { TaskViewsService } from './task-views.service.js';

/**
 * Módulo Tarefas (Módulo 08).
 *
 * Etapa 2: acesso ao módulo e páginas com membros. Etapa 4: colunas, quadro e
 * tarefas. Etapa 5: painel da tarefa, subtarefas e etiquetas. Etapa 6:
 * comentários e "Visto por". Etapa 7: lembretes de tarefa, na fila própria
 * `task-reminders`. Os serviços são exportados para as etapas seguintes
 * (pesquisa) reaproveitarem as regras de acesso.
 *
 * A ordem dos controllers importa: `GET /tasks/access` precisa ser registrado
 * antes de `GET /tasks/:id`, senão o parâmetro engoliria o literal.
 */
@Module({
  imports: [
    BullModule.forRoot({ connection: { url: env().REDIS_URL } }),
    BullModule.registerQueue({ name: TASK_REMINDERS_QUEUE }),
    NotificationsModule,
    RealtimeModule,
  ],
  controllers: [
    TaskAccessController,
    TaskPagesController,
    TaskImportController,
    TaskColumnsController,
    TaskBoardController,
    TaskLabelsController,
    TaskSubtasksController,
    TaskCommentsController,
    TaskViewsController,
    TaskRemindersController,
    TaskAttachmentsController,
    TaskTasksController,
  ],
  providers: [
    TaskAccessService,
    TaskPagesService,
    TaskImportService,
    TaskColumnsService,
    TaskBoardService,
    TaskDetailService,
    TaskSubtasksService,
    TaskLabelsService,
    TaskCommentsService,
    TaskViewsService,
    TaskRemindersService,
    TaskAttachmentsService,
    TaskRemindersProcessor,
    TaskRemindersScheduler,
  ],
  exports: [
    TaskAccessService,
    TaskPagesService,
    TaskColumnsService,
    TaskBoardService,
    TaskDetailService,
    TaskSubtasksService,
    TaskLabelsService,
    TaskCommentsService,
    TaskViewsService,
    TaskRemindersService,
    TaskAttachmentsService,
  ],
})
export class TasksModule {}
