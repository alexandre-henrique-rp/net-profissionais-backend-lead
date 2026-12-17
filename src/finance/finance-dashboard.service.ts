import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { toNumber } from '../dashboard/metrics.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { fromCents, invoiceIsOverdue, toCents } from './billing.js';
import type { FinanceDashboardQueryDto } from './dto/finance-dashboard-query.dto.js';
import { FinanceCommissionsService } from './finance-commissions.service.js';
import { resolveFinancePeriod, todayInSaoPaulo } from './finance-dates.js';
import { FinanceDealsService } from './finance-deals.service.js';
import type { FinanceDashboard } from './finance.types.js';
import { wonDealConditions } from './won-stage.js';

/** Ganhos recentes do painel (ainda não pagos). */
const RECENT_LIMIT = 5;

/**
 * Dashboard do Financeiro (`Tela 02-F`, ADR-011, ASM-182).
 *
 * A coorte são os negócios ganhos com data do ganho no período; o recebido
 * conta as parcelas pagas no período em qualquer negócio ganho. Meta e
 * comissões são as do mês do fim do período. O período é resolvido em
 * America/Sao_Paulo (decisão do dono do produto, ASM-193).
 */
@Injectable()
export class FinanceDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly deals: FinanceDealsService,
    private readonly commissions: FinanceCommissionsService,
  ) {}

  async getDashboard(
    user: AuthUser,
    query: FinanceDashboardQueryDto,
    now: Date = new Date(),
  ): Promise<FinanceDashboard> {
    const { tenantId } = user;
    // Bordas em São Paulo: a coorte, o recebido, a meta e as comissões caem
    // no mesmo mês mesmo com o servidor em UTC (ASM-193).
    const period = resolveFinancePeriod(
      query.period,
      query.start_date,
      query.end_date,
      now,
    );
    const from = period.fromDay;
    const to = period.toDay;
    const today = todayInSaoPaulo(now);

    const [cohort, received, month] = await Promise.all([
      this.deals.loadDeals(
        tenantId,
        { wonRange: { from: period.from, to: period.to } },
        today,
      ),
      this.prisma.dealInvoice.findMany({
        where: {
          tenantId,
          status: 'PAGA',
          // `paidAt` é `@db.Date`: as bordas são os dias do período à meia-noite UTC.
          paidAt: {
            gte: new Date(`${from}T00:00:00.000Z`),
            lte: new Date(`${to}T00:00:00.000Z`),
          },
          tenantLead: wonDealConditions(),
        },
        select: { paidAmount: true },
      }),
      this.commissions.computeMonth(tenantId, to.slice(0, 7)),
    ]);

    const kpis = {
      won: 0,
      toBill: 0,
      withoutInvoice: 0,
      partial: 0,
      receivable: 0,
      overdue: 0,
    };

    for (const { deal, invoices, status } of cohort) {
      const ticket = toCents(deal.ticket_value);

      kpis.won += ticket;
      kpis.toBill += Math.max(0, ticket - toCents(deal.invoiced_amount));

      if (deal.invoices_total === 0) kpis.withoutInvoice += 1;
      if (status === 'PARCIAL') kpis.partial += 1;

      for (const invoice of invoices) {
        if (invoice.status !== 'EM_ABERTO') continue;

        kpis.receivable += toCents(invoice.amount);

        if (invoiceIsOverdue(invoice, today)) kpis.overdue += 1;
      }
    }

    const receivedCents = received.reduce(
      (sum, invoice) => sum + toCents(toNumber(invoice.paidAmount)),
      0,
    );
    const pending = month.rows.filter(
      (row) => row.commission_amount > 0 && !row.payout,
    );

    return {
      period: { from, to, label: period.label },
      kpis: {
        won_amount: fromCents(kpis.won),
        won_count: cohort.length,
        to_bill_amount: fromCents(kpis.toBill),
        to_bill_without_invoice: kpis.withoutInvoice,
        partial_count: kpis.partial,
        receivable_amount: fromCents(kpis.receivable),
        overdue_installments: kpis.overdue,
        received_amount: fromCents(receivedCents),
        received_installments: received.length,
      },
      team_goal: { amount: month.team_goal, achieved: month.totals.won_amount },
      default_rate: month.default_rate,
      sellers: month.rows,
      commissions: {
        pending_amount: month.totals.pending_amount,
        pending_count: pending.length,
      },
      recent: cohort
        .filter((row) => row.status !== 'PAGO')
        .slice(0, RECENT_LIMIT)
        .map((row) => row.deal),
    };
  }
}
