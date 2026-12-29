import { Reflector } from '@nestjs/core';
import { AgendaController } from '../../agenda/agenda.controller.js';
import { DashboardController } from '../../dashboard/dashboard.controller.js';
import { ExportController } from '../../export/export.controller.js';
import { FinanceCommissionsController } from '../../finance/finance-commissions.controller.js';
import { FinanceDealsController } from '../../finance/finance-deals.controller.js';
import { FinanceInvoicesController } from '../../finance/finance-invoices.controller.js';
import { AisaController } from '../../integrations/aisa/aisa.controller.js';
import { BrasilApiController } from '../../integrations/brasilapi/brasilapi.controller.js';
import { LeadDetailController } from '../../lead-detail/lead-detail.controller.js';
import { LeadsController } from '../../leads/leads.controller.js';
import {
  LeadTasksController,
  NotificationsController,
} from '../../notifications/notifications.controller.js';
import { PipelineController } from '../../pipeline/pipeline.controller.js';
import { PushAdminController } from '../../push-admin/push-admin.controller.js';
import { PushController } from '../../push/push.controller.js';
import { RealtimeController } from '../../realtime/realtime.controller.js';
import { StagesController } from '../../stages/stages.controller.js';
import { TaskAccessController } from '../../tasks/task-access.controller.js';
import { TaskPagesController } from '../../tasks/task-pages.controller.js';
import { UsersController } from '../../users/users.controller.js';
import { ROLES_KEY } from './roles.decorator.js';

/** Qualquer classe de controller. */
type Controller = abstract new (...args: never[]) => object;

/** Uma rota: o controller e o nome do método. */
type Rota = readonly [Controller, string];

/** Os papéis que o `RolesGuard` lê para a rota (método primeiro, depois a classe). */
function papeisDa([controller, metodo]: Rota): string[] | undefined {
  const handler = (controller.prototype as Record<string, unknown>)[metodo];
  expect(typeof handler, `${controller.name}.${metodo}`).toBe('function');
  return new Reflector().getAllAndOverride<string[]>(ROLES_KEY, [
    handler as () => unknown,
    controller,
  ]);
}

const rotas = (controller: Controller, metodos: readonly string[]): Rota[] =>
  metodos.map((metodo) => [controller, metodo] as const);

/** As rotas existentes que o doc 09 §14 abre ao Financeiro. */
const ACEITA: Rota[] = [
  ...rotas(AgendaController, [
    'list',
    'create',
    'update',
    'complete',
    'reopen',
    'remove',
    'restore',
    'details',
    'getNotifications',
    'updateNotifications',
    'createSubtask',
    'updateSubtask',
    'deleteSubtask',
    'createComment',
    'markCommentsViewed',
    'deleteComment',
    'uploadAttachment',
    'downloadAttachment',
    'deleteAttachment',
  ]),
  ...rotas(NotificationsController, [
    'list',
    'unreadCount',
    'markRead',
    'markAllRead',
  ]),
  ...rotas(LeadTasksController, ['listTasks', 'createTask', 'completeTask']),
  ...rotas(PushController, [
    'publicKey',
    'subscribe',
    'list',
    'remove',
    'test',
  ]),
  ...rotas(RealtimeController, ['events']),
  ...rotas(BrasilApiController, ['lookupCnpj']),
  ...rotas(LeadsController, ['createManual', 'findPool']),
  ...rotas(LeadDetailController, [
    'findOne',
    'createTimelineNote',
    'updateTimelineNote',
  ]),
  ...rotas(PipelineController, ['updateCommercialTerms']),
];

/** As rotas novas do Financeiro: só Financeiro e Administrador (ASM-173). */
const SO_FINANCEIRO_E_ADMIN: Rota[] = [
  ...rotas(FinanceDealsController, ['list', 'export']),
  ...rotas(FinanceInvoicesController, [
    'getInvoices',
    'saveInvoices',
    'pay',
    'cancel',
  ]),
  ...rotas(FinanceCommissionsController, [
    'getMonth',
    'setDefaultRate',
    'setUserRate',
    'markPaid',
    'undoPayout',
    'setTeamGoal',
    'setUserGoal',
  ]),
  ...rotas(DashboardController, ['finance']),
];

/** Métodos declarados no controller (sem o construtor). */
function metodosDe(controller: Controller): string[] {
  return Object.getOwnPropertyNames(controller.prototype)
    .filter((nome) => nome !== 'constructor')
    .sort();
}

/** As rotas que continuam fechadas ao Financeiro. */
const NEGA: Rota[] = [
  ...rotas(AgendaController, ['people']),
  ...rotas(PipelineController, ['getPipeline', 'moveStage', 'markAsLost']),
  ...rotas(LeadsController, ['claim']),
  ...rotas(LeadDetailController, ['update', 'unlink']),
  ...rotas(ExportController, ['exportLeads']),
  ...rotas(StagesController, [
    'board',
    'create',
    'update',
    'remove',
    'listPattern',
    'createPattern',
    'updatePattern',
    'removePattern',
  ]),
  ...rotas(UsersController, [
    'list',
    'invite',
    'resendInvite',
    'update',
    'remove',
    'block',
  ]),
  ...rotas(TaskAccessController, ['list', 'grant', 'revoke']),
  ...rotas(TaskPagesController, [
    'create',
    'update',
    'remove',
    'restore',
    'addMembers',
    'removeMember',
  ]),
  ...rotas(PushAdminController, ['recipients', 'send']),
  ...rotas(NotificationsController, ['broadcast']),
  ...rotas(DashboardController, ['admin', 'seller', 'captador']),
  ...rotas(AisaController, [
    'getConfig',
    'updateConfig',
    'searchLeads',
    'importLeads',
  ]),
];

describe('matriz de acesso do Financeiro', () => {
  it('abre ao Financeiro só as rotas da matriz do doc 09 §14 @spec:AC-469', () => {
    expect(ACEITA).toHaveLength(39);

    for (const rota of ACEITA) {
      const papeis = papeisDa(rota);
      expect(papeis, `${rota[0].name}.${rota[1]}`).toContain('FINANCEIRO');
      // Os papéis que já tinham acesso continuam lá.
      expect(papeis, `${rota[0].name}.${rota[1]}`).toContain('ADMIN');
    }

    for (const rota of NEGA) {
      const papeis = papeisDa(rota);
      expect(papeis, `${rota[0].name}.${rota[1]}`).toBeDefined();
      expect(papeis, `${rota[0].name}.${rota[1]}`).not.toContain('FINANCEIRO');
    }

    // Todo método dos 3 controllers de `finance` entra na lista (nenhum fica de fora).
    for (const controller of [
      FinanceDealsController,
      FinanceInvoicesController,
      FinanceCommissionsController,
    ]) {
      const listados = SO_FINANCEIRO_E_ADMIN.filter(
        ([classe]) => classe === controller,
      )
        .map(([, metodo]) => metodo)
        .sort();
      expect(listados, controller.name).toEqual(metodosDe(controller));
    }

    for (const rota of SO_FINANCEIRO_E_ADMIN) {
      expect(papeisDa(rota), `${rota[0].name}.${rota[1]}`).toEqual([
        'FINANCEIRO',
        'ADMIN',
      ]);
    }
  });
});
