import { Module } from '@nestjs/common';
import { FinanceCommissionsController } from './finance-commissions.controller.js';
import { FinanceCommissionsService } from './finance-commissions.service.js';
import { FinanceDashboardService } from './finance-dashboard.service.js';
import { FinanceDealsController } from './finance-deals.controller.js';
import { FinanceDealsService } from './finance-deals.service.js';
import { FinanceGoalsService } from './finance-goals.service.js';
import { FinanceInvoicesController } from './finance-invoices.controller.js';
import { FinanceInvoicesService } from './finance-invoices.service.js';

/**
 * Perfil Financeiro (ADR-011): negócios ganhos, parcelas, comissões e metas.
 *
 * `FinanceDashboardService` é exportado porque `GET /dashboard/finance` mora
 * no `DashboardController`, ao lado dos outros painéis. `PrismaService` vem do
 * módulo global.
 */
@Module({
  controllers: [
    FinanceDealsController,
    FinanceInvoicesController,
    FinanceCommissionsController,
  ],
  providers: [
    FinanceDealsService,
    FinanceInvoicesService,
    FinanceCommissionsService,
    FinanceGoalsService,
    FinanceDashboardService,
  ],
  exports: [FinanceDealsService, FinanceDashboardService],
})
export class FinanceModule {}
