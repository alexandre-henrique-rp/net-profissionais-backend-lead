import { Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { toNumber } from '../dashboard/metrics.js';
import { UUID_PATTERN } from '../lead-detail/lead-detail.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  commissionCents,
  effectiveRate,
  fromCents,
  toCents,
} from './billing.js';
import type { MarkPayoutDto } from './dto/commission.dto.js';
import {
  isValidMonth,
  monthToDate,
  parseDateOnly,
  toDateOnly,
} from './finance-dates.js';
import { buildWonDealsWhere } from './finance-deals.query.js';
import { WON_DEALS_LIMIT } from './finance-deals.service.js';
import { financeValidation, userNotFound } from './finance-errors.js';
import type {
  CommissionPayoutResponse,
  CommissionPayoutSummary,
  CommissionRow,
  CommissionsMonth,
  DefaultRateResponse,
  UndoPayoutResponse,
  UserRateResponse,
} from './finance.types.js';

/** Registro de `CommissionPayout` lido do Prisma. */
interface PayoutRow {
  userId: string;
  userName: string;
  month: Date;
  paidAt: Date;
  amount: unknown;
  rate: unknown;
  baseAmount: unknown;
}

const PAYOUT_SELECT = {
  userId: true,
  userName: true,
  month: true,
  paidAt: true,
  amount: true,
  rate: true,
  baseAmount: true,
} as const;

function toPayoutSummary(payout: PayoutRow): CommissionPayoutSummary {
  return {
    paid_at: toDateOnly(payout.paidAt),
    amount: toNumber(payout.amount) ?? 0,
    rate: toNumber(payout.rate) ?? 0,
    base_amount: toNumber(payout.baseAmount) ?? 0,
  };
}

function toPayoutResponse(payout: PayoutRow): CommissionPayoutResponse {
  return {
    user_id: payout.userId,
    month: toDateOnly(payout.month).slice(0, 7),
    ...toPayoutSummary(payout),
  };
}

/**
 * Comissões e percentuais (`Tela 09-C`, ADR-011).
 *
 * O mês da comissão é o mês do ganho (ASM-180). A comissão de cada negócio é
 * `ticket × percentual vigente`; marcar o mês como pago congela base,
 * percentual e valor. No mês pago a linha usa o percentual congelado, como a
 * lista de negócios (ASM-189, ASM-192): só a mudança de valor ou de negócios
 * aparece como divergência.
 */
@Injectable()
export class FinanceCommissionsService {
  private readonly logger = new Logger(FinanceCommissionsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Linhas do mês: quem tem negócio ganho no mês (com vendedor), meta no mês
   * ou comissão paga no mês, por nome. Totais e comissão pendente (com
   * comissão e sem pagamento).
   */
  async computeMonth(
    tenantId: string,
    month: string,
  ): Promise<CommissionsMonth> {
    const monthDate = monthToDate(month);
    const [tenant, deals, goals, teamGoal, payouts] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { defaultCommissionRate: true },
      }),
      this.prisma.tenantLead.findMany({
        where: {
          ...buildWonDealsWhere(tenantId, { month }),
          assignedUserId: { not: null },
        },
        select: { assignedUserId: true, ticketValue: true },
        take: WON_DEALS_LIMIT,
      }),
      this.prisma.salesGoal.findMany({
        where: { tenantId, month: monthDate },
        select: { userId: true, amount: true },
      }),
      this.prisma.teamSalesGoal.findUnique({
        where: { tenantId_month: { tenantId, month: monthDate } },
        select: { amount: true },
      }),
      this.prisma.commissionPayout.findMany({
        where: { tenantId, month: monthDate },
        select: PAYOUT_SELECT,
      }),
    ]);

    const defaultRate = toNumber(tenant?.defaultCommissionRate) ?? 0;
    const ticketsByUser = new Map<string, number[]>();

    for (const deal of deals) {
      if (!deal.assignedUserId) continue;

      const tickets = ticketsByUser.get(deal.assignedUserId) ?? [];
      tickets.push(toCents(toNumber(deal.ticketValue)));
      ticketsByUser.set(deal.assignedUserId, tickets);
    }

    const goalsByUser = new Map(
      goals.map((goal) => [goal.userId, toNumber(goal.amount)] as const),
    );
    const payoutsByUser = new Map(
      payouts.map((payout) => [payout.userId, payout] as const),
    );
    // O mês pago também gera linha: se o ganho saiu de Ganho (ASM-179) e o
    // vendedor não tem meta, a linha continua com o pagamento, a divergência e
    // o "Desfazer" (doc 09 §13).
    const userIds = [
      ...new Set([
        ...ticketsByUser.keys(),
        ...goalsByUser.keys(),
        ...payoutsByUser.keys(),
      ]),
    ];
    const found =
      userIds.length === 0
        ? []
        : await this.prisma.user.findMany({
            where: { tenantId, id: { in: userIds } },
            select: { id: true, name: true, commissionRate: true },
          });
    const foundIds = new Set(found.map((user) => user.id));
    // Vendedor excluído com o mês pago: a linha fica com o nome congelado no
    // pagamento, para o "Desfazer" continuar alcançável (ASM-191).
    const users: Array<{ id: string; name: string; commissionRate: unknown }> =
      [
        ...found,
        ...payouts
          .filter((payout) => !foundIds.has(payout.userId))
          .map((payout) => ({
            id: payout.userId,
            name: payout.userName,
            commissionRate: null,
          })),
      ];

    users.sort(
      (a, b) =>
        a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id),
    );

    const totals = { goal: 0, won: 0, commission: 0, pending: 0 };
    const rows: CommissionRow[] = users.map((user) => {
      const current = effectiveRate(toNumber(user.commissionRate), defaultRate);
      const payout = payoutsByUser.get(user.id);
      // Mês pago: o percentual congelado vale aqui e na lista de negócios.
      const rate = payout
        ? (toNumber(payout.rate) ?? current.rate)
        : current.rate;
      const tickets = ticketsByUser.get(user.id) ?? [];
      const wonCents = tickets.reduce((sum, cents) => sum + cents, 0);
      const commission = tickets.reduce(
        (sum, cents) => sum + commissionCents(cents, rate),
        0,
      );
      const goal = goalsByUser.get(user.id) ?? null;

      totals.goal += toCents(goal);
      totals.won += wonCents;
      totals.commission += commission;

      if (commission > 0 && !payout) {
        totals.pending += commission;
      }

      return {
        user: { id: user.id, name: user.name },
        rate,
        rate_source: current.source,
        goal_amount: goal,
        won_amount: fromCents(wonCents),
        commission_amount: fromCents(commission),
        payout: payout ? toPayoutSummary(payout) : null,
        diverged:
          payout !== undefined &&
          toCents(toNumber(payout.amount)) !== commission,
      };
    });

    return {
      month,
      default_rate: defaultRate,
      team_goal: toNumber(teamGoal?.amount),
      rows,
      totals: {
        goal_amount: fromCents(totals.goal),
        won_amount: fromCents(totals.won),
        commission_amount: fromCents(totals.commission),
        pending_amount: fromCents(totals.pending),
      },
    };
  }

  /** `GET /finance/commissions?month=`. */
  async getMonth(user: AuthUser, month: string): Promise<CommissionsMonth> {
    return this.computeMonth(user.tenantId, month);
  }

  /** `PUT /finance/commission-settings`: percentual padrão (0% = sem comissão). */
  async setDefaultRate(
    user: AuthUser,
    rate: number,
  ): Promise<DefaultRateResponse> {
    const tenant = await this.prisma.tenant.update({
      where: { id: user.tenantId },
      data: { defaultCommissionRate: rate.toFixed(2) },
      select: { defaultCommissionRate: true },
    });

    return { default_rate: toNumber(tenant.defaultCommissionRate) ?? 0 };
  }

  /** `PUT /finance/commissions/:userId/rate`: `null` volta ao padrão. */
  async setUserRate(
    user: AuthUser,
    userId: string,
    rate: number | null,
  ): Promise<UserRateResponse> {
    if (!UUID_PATTERN.test(userId)) {
      throw userNotFound();
    }

    const { count } = await this.prisma.user.updateMany({
      where: { id: userId, tenantId: user.tenantId },
      data: { commissionRate: rate === null ? null : rate.toFixed(2) },
    });

    if (count === 0) {
      throw userNotFound();
    }

    const defaultRate = await this.defaultRate(user.tenantId);
    const effective = effectiveRate(rate, defaultRate);

    return {
      user_id: userId,
      rate: effective.rate,
      rate_source: effective.source,
    };
  }

  /**
   * `POST /finance/commissions/:userId/payouts`: congela a base, o percentual
   * e o valor da linha do mês. Idempotente: o mês já pago devolve o registro
   * existente (ASM-187).
   */
  async markPaid(
    user: AuthUser,
    userId: string,
    dto: MarkPayoutDto,
  ): Promise<CommissionPayoutResponse> {
    const paidAt = parseDateOnly(dto.paid_at);

    if (!paidAt) {
      throw financeValidation('A data do pagamento não existe no calendário.');
    }

    const { tenantId } = user;
    const seller = await this.findTenantUser(tenantId, userId);
    const key = { tenantId, userId, month: monthToDate(dto.month) };
    const existing = await this.prisma.commissionPayout.findUnique({
      where: { tenantId_userId_month: key },
      select: PAYOUT_SELECT,
    });

    if (existing) {
      return toPayoutResponse(existing);
    }

    const summary = await this.computeMonth(tenantId, dto.month);
    const row = summary.rows.find((candidate) => candidate.user.id === userId);
    const rate =
      row?.rate ??
      effectiveRate(toNumber(seller.commissionRate), summary.default_rate).rate;

    // `update: {}`: se outra aba marcou no meio, devolve o que ela gravou.
    const payout = await this.prisma.commissionPayout.upsert({
      where: { tenantId_userId_month: key },
      create: {
        ...key,
        userName: seller.name,
        baseAmount: (row?.won_amount ?? 0).toFixed(2),
        rate: rate.toFixed(2),
        amount: (row?.commission_amount ?? 0).toFixed(2),
        paidAt,
        paidByUserId: user.userId,
      },
      update: {},
      select: PAYOUT_SELECT,
    });

    return toPayoutResponse(payout);
  }

  /** `DELETE /finance/commissions/:userId/payouts/:month`: desfaz o pagamento. */
  async undoPayout(
    user: AuthUser,
    userId: string,
    month: string,
  ): Promise<UndoPayoutResponse> {
    if (!isValidMonth(month)) {
      throw financeValidation('O mês deve estar no formato AAAA-MM.');
    }

    if (!UUID_PATTERN.test(userId)) {
      throw userNotFound();
    }

    const { tenantId } = user;
    // Sem exigir o usuário antes: o pagamento de um vendedor excluído também
    // pode ser desfeito (ASM-191).
    const { count } = await this.prisma.commissionPayout.deleteMany({
      where: { tenantId, userId, month: monthToDate(month) },
    });

    if (count > 0) {
      this.logger.log(
        `Pagamento de comissão desfeito: vendedor ${userId}, mês ${month}, tenant ${tenantId}, por ${user.userId}.`,
      );
      return { deleted: true };
    }

    // Nada a desfazer: usuário de outro tenant (ou inexistente) continua 404.
    await this.findTenantUser(tenantId, userId);

    return { deleted: false };
  }

  /** Usuário do tenant da sessão, senão 404 `USER_NOT_FOUND`. */
  private async findTenantUser(
    tenantId: string,
    userId: string,
  ): Promise<{ id: string; name: string; commissionRate: unknown }> {
    if (!UUID_PATTERN.test(userId)) {
      throw userNotFound();
    }

    const found = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
      select: { id: true, name: true, commissionRate: true },
    });

    if (!found) {
      throw userNotFound();
    }

    return found;
  }

  private async defaultRate(tenantId: string): Promise<number> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { defaultCommissionRate: true },
    });

    return toNumber(tenant?.defaultCommissionRate) ?? 0;
  }
}
