import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';

/**
 * Dashboards por perfil.
 *
 * `DashboardService` é exportado porque a tela de homologação e o futuro
 * relatório consolidado reaproveitam as mesmas agregações. `PrismaService`
 * vem do módulo global. O painel do Financeiro (`GET /dashboard/finance`) é
 * calculado pelo `FinanceDashboardService`, importado do `FinanceModule`.
 */
@Module({
  imports: [FinanceModule],
  controllers: [DashboardController],
  providers: [DashboardService],
  exports: [DashboardService],
})
export class DashboardModule {}
