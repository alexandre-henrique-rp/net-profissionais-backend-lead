import { Injectable } from '@nestjs/common';
import { toNumber } from '../dashboard/metrics.js';
import { UUID_PATTERN } from '../lead-detail/lead-detail.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { monthToDate } from './finance-dates.js';
import { userNotFound } from './finance-errors.js';
import type { TeamGoalResponse, UserGoalResponse } from './finance.types.js';

/**
 * Metas de venda do mês (`Tela 09-C`, ADR-011): do time e de cada vendedor.
 * A meta é gravada no primeiro dia do mês; `null` apaga.
 */
@Injectable()
export class FinanceGoalsService {
  constructor(private readonly prisma: PrismaService) {}

  /** `PUT /finance/goals/team?month=`. */
  async setTeamGoal(
    tenantId: string,
    month: string,
    amount: number | null,
  ): Promise<TeamGoalResponse> {
    const monthDate = monthToDate(month);

    if (amount === null) {
      await this.prisma.teamSalesGoal.deleteMany({
        where: { tenantId, month: monthDate },
      });

      return { month, amount: null };
    }

    const value = amount.toFixed(2);
    const goal = await this.prisma.teamSalesGoal.upsert({
      where: { tenantId_month: { tenantId, month: monthDate } },
      create: { tenantId, month: monthDate, amount: value },
      update: { amount: value },
      select: { amount: true },
    });

    return { month, amount: toNumber(goal.amount) };
  }

  /** `PUT /finance/goals/:userId?month=`; usuário de outro tenant → 404. */
  async setUserGoal(
    tenantId: string,
    userId: string,
    month: string,
    amount: number | null,
  ): Promise<UserGoalResponse> {
    if (!UUID_PATTERN.test(userId)) {
      throw userNotFound();
    }

    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
      select: { id: true },
    });

    if (!user) {
      throw userNotFound();
    }

    const monthDate = monthToDate(month);

    if (amount === null) {
      await this.prisma.salesGoal.deleteMany({
        where: { tenantId, userId, month: monthDate },
      });

      return { user_id: userId, month, amount: null };
    }

    const value = amount.toFixed(2);
    const goal = await this.prisma.salesGoal.upsert({
      where: { tenantId_userId_month: { tenantId, userId, month: monthDate } },
      create: { tenantId, userId, month: monthDate, amount: value },
      update: { amount: value },
      select: { amount: true },
    });

    return { user_id: userId, month, amount: toNumber(goal.amount) };
  }
}
