import { Logger } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { FinanceCommissionsService } from './finance-commissions.service.js';
import { buildWonDealsWhere } from './finance-deals.query.js';
import { FinanceGoalsService } from './finance-goals.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const RAFAEL = '22222222-2222-4222-8222-222222222222';
const MARIANA = '33333333-3333-4333-8333-333333333333';
const VITOR = '44444444-4444-4444-8444-444444444444';

const financeUser: AuthUser = {
  userId: '55555555-5555-4555-8555-555555555555',
  tenantId: TENANT_ID,
  sessionId: 'sess-fin',
  role: 'USUARIO',
  operationalRole: 'FINANCEIRO',
};

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const money = (value: string) => new Prisma.Decimal(value);

/**
 * Linhas de `COMMISSIONS_MONTH` (`frontend/src/test/apiMock.ts`), já na ordem
 * por nome que o backend devolve.
 */
const FIXTURE_ROWS = {
  mariana: {
    user: { id: MARIANA, name: 'Mariana Costa' },
    rate: 2,
    rate_source: 'USER',
    goal_amount: 150000,
    won_amount: 142500,
    commission_amount: 2850,
    payout: null,
    diverged: false,
  },
  rafael: {
    user: { id: RAFAEL, name: 'Rafael Nunes' },
    rate: 0,
    rate_source: 'DEFAULT',
    goal_amount: 200000,
    won_amount: 190000,
    commission_amount: 0,
    payout: null,
    diverged: false,
  },
  vitor: {
    user: { id: VITOR, name: 'Vitor Santos' },
    rate: 3,
    rate_source: 'USER',
    goal_amount: null,
    won_amount: 64000,
    commission_amount: 1920,
    payout: {
      paid_at: '2026-11-05',
      amount: 1920,
      rate: 3,
      base_amount: 64000,
    },
    diverged: false,
  },
};

const VITOR_PAYOUT = {
  userId: VITOR,
  userName: 'Vitor Santos',
  month: day('2026-10-01'),
  paidAt: day('2026-11-05'),
  amount: money('1920.00'),
  rate: money('3.00'),
  baseAmount: money('64000.00'),
};

function createPrismaDouble() {
  return {
    tenant: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ defaultCommissionRate: money('0.00') }),
      update: vi.fn(),
    },
    tenantLead: {
      findMany: vi.fn().mockResolvedValue([
        { assignedUserId: RAFAEL, ticketValue: money('100000.00') },
        { assignedUserId: RAFAEL, ticketValue: money('90000.00') },
        { assignedUserId: MARIANA, ticketValue: money('142500.00') },
        { assignedUserId: VITOR, ticketValue: money('64000.00') },
      ]),
    },
    salesGoal: {
      findMany: vi.fn().mockResolvedValue([
        { userId: RAFAEL, amount: money('200000.00') },
        { userId: MARIANA, amount: money('150000.00') },
      ]),
      upsert: vi.fn(),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    teamSalesGoal: {
      findUnique: vi.fn().mockResolvedValue({ amount: money('500000.00') }),
      upsert: vi.fn(),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    commissionPayout: {
      findMany: vi.fn().mockResolvedValue([VITOR_PAYOUT]),
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn(),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    user: {
      findMany: vi.fn().mockResolvedValue([
        { id: VITOR, name: 'Vitor Santos', commissionRate: money('3.00') },
        { id: RAFAEL, name: 'Rafael Nunes', commissionRate: null },
        { id: MARIANA, name: 'Mariana Costa', commissionRate: money('2.00') },
      ]),
      findFirst: vi.fn().mockResolvedValue({
        id: MARIANA,
        name: 'Mariana Costa',
        commissionRate: money('2.00'),
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
}

async function expectBusinessError(
  promise: Promise<unknown>,
  status: number,
  code: string,
): Promise<void> {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BusinessException);
  expect((error as BusinessException).getStatus()).toBe(status);
  expect((error as BusinessException).code).toBe(code);
}

describe('FinanceCommissionsService', () => {
  let prisma: ReturnType<typeof createPrismaDouble>;
  let service: FinanceCommissionsService;

  beforeEach(() => {
    prisma = createPrismaDouble();
    service = new FinanceCommissionsService(prisma as unknown as PrismaService);
  });

  it('monta as linhas por ganho ou meta com os números da fixture COMMISSIONS_MONTH @spec:AC-486', async () => {
    const month = await service.getMonth(financeUser, '2026-10');

    expect(Object.keys(month).sort()).toEqual(
      ['month', 'default_rate', 'team_goal', 'rows', 'totals'].sort(),
    );
    expect(month).toEqual({
      month: '2026-10',
      default_rate: 0,
      team_goal: 500000,
      rows: [FIXTURE_ROWS.mariana, FIXTURE_ROWS.rafael, FIXTURE_ROWS.vitor],
      totals: {
        goal_amount: 350000,
        won_amount: 396500,
        commission_amount: 4770,
        pending_amount: 2850,
      },
    });

    // Ganhos do mês (fuso de São Paulo) com vendedor, pela regra de negócio ganho.
    expect(prisma.tenantLead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          ...buildWonDealsWhere(TENANT_ID, { month: '2026-10' }),
          assignedUserId: { not: null },
        },
      }),
    );
    expect(prisma.salesGoal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: TENANT_ID, month: day('2026-10-01') },
      }),
    );
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: TENANT_ID, id: { in: [RAFAEL, MARIANA, VITOR] } },
      }),
    );
  });

  it('quem só tem meta aparece com ganho zero; mês sem ganho, meta nem pagamento não consulta usuários @spec:AC-486', async () => {
    prisma.tenantLead.findMany.mockResolvedValueOnce([]);
    prisma.commissionPayout.findMany.mockResolvedValueOnce([]);
    prisma.teamSalesGoal.findUnique.mockResolvedValueOnce(null);
    prisma.user.findMany.mockResolvedValueOnce([
      { id: RAFAEL, name: 'Rafael Nunes', commissionRate: null },
      { id: MARIANA, name: 'Mariana Costa', commissionRate: money('2.00') },
    ]);

    const onlyGoals = await service.computeMonth(TENANT_ID, '2026-11');
    expect(onlyGoals.team_goal).toBeNull();
    expect(
      onlyGoals.rows.map((row) => [
        row.user.name,
        row.won_amount,
        row.goal_amount,
      ]),
    ).toEqual([
      ['Mariana Costa', 0, 150000],
      ['Rafael Nunes', 0, 200000],
    ]);
    expect(onlyGoals.totals.pending_amount).toBe(0);

    prisma.tenantLead.findMany.mockResolvedValueOnce([]);
    prisma.salesGoal.findMany.mockResolvedValueOnce([]);
    prisma.commissionPayout.findMany.mockResolvedValueOnce([]);
    prisma.user.findMany.mockClear();
    const empty = await service.computeMonth(TENANT_ID, '2026-12');
    expect(empty.rows).toEqual([]);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('grava o percentual padrão e o do vendedor; null volta ao padrão; outro tenant é 404 @spec:AC-487', async () => {
    prisma.tenant.update.mockResolvedValue({
      defaultCommissionRate: money('2.50'),
    });
    await expect(service.setDefaultRate(financeUser, 2.5)).resolves.toEqual({
      default_rate: 2.5,
    });
    expect(prisma.tenant.update).toHaveBeenCalledWith({
      where: { id: TENANT_ID },
      data: { defaultCommissionRate: '2.50' },
      select: { defaultCommissionRate: true },
    });

    await expect(service.setUserRate(financeUser, MARIANA, 2)).resolves.toEqual(
      {
        user_id: MARIANA,
        rate: 2,
        rate_source: 'USER',
      },
    );
    expect(prisma.user.updateMany).toHaveBeenLastCalledWith({
      where: { id: MARIANA, tenantId: TENANT_ID },
      data: { commissionRate: '2.00' },
    });

    prisma.tenant.findUnique.mockResolvedValueOnce({
      defaultCommissionRate: money('1.50'),
    });
    await expect(
      service.setUserRate(financeUser, MARIANA, null),
    ).resolves.toEqual({
      user_id: MARIANA,
      rate: 1.5,
      rate_source: 'DEFAULT',
    });
    expect(prisma.user.updateMany).toHaveBeenLastCalledWith({
      where: { id: MARIANA, tenantId: TENANT_ID },
      data: { commissionRate: null },
    });

    prisma.user.updateMany.mockResolvedValueOnce({ count: 0 });
    await expectBusinessError(
      service.setUserRate(financeUser, VITOR, 3),
      404,
      'USER_NOT_FOUND',
    );
    await expectBusinessError(
      service.setUserRate(financeUser, 'nao-e-uuid', 3),
      404,
      'USER_NOT_FOUND',
    );
  });

  it('marca a comissão paga congelando base, percentual e valor, sem duplicar @spec:AC-489', async () => {
    prisma.commissionPayout.upsert.mockImplementation(async ({ create }) => ({
      userId: create.userId,
      month: create.month,
      paidAt: create.paidAt,
      amount: money(create.amount),
      rate: money(create.rate),
      baseAmount: money(create.baseAmount),
    }));

    const payout = await service.markPaid(financeUser, MARIANA, {
      month: '2026-10',
      paid_at: '2026-11-05',
    });

    expect(payout).toEqual({
      user_id: MARIANA,
      month: '2026-10',
      paid_at: '2026-11-05',
      amount: 2850,
      rate: 2,
      base_amount: 142500,
    });
    expect(prisma.commissionPayout.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId_userId_month: {
            tenantId: TENANT_ID,
            userId: MARIANA,
            month: day('2026-10-01'),
          },
        },
        create: {
          tenantId: TENANT_ID,
          userId: MARIANA,
          userName: 'Mariana Costa',
          month: day('2026-10-01'),
          baseAmount: '142500.00',
          rate: '2.00',
          amount: '2850.00',
          paidAt: day('2026-11-05'),
          paidByUserId: financeUser.userId,
        },
        update: {},
      }),
    );

    // Já pago: devolve o registro existente e não grava de novo.
    prisma.commissionPayout.upsert.mockClear();
    prisma.user.findFirst.mockResolvedValueOnce({
      id: VITOR,
      name: 'Vitor Santos',
      commissionRate: money('5.00'),
    });
    prisma.commissionPayout.findUnique.mockResolvedValueOnce(VITOR_PAYOUT);
    await expect(
      service.markPaid(financeUser, VITOR, {
        month: '2026-10',
        paid_at: '2026-12-01',
      }),
    ).resolves.toEqual({
      user_id: VITOR,
      month: '2026-10',
      paid_at: '2026-11-05',
      amount: 1920,
      rate: 3,
      base_amount: 64000,
    });
    expect(prisma.commissionPayout.upsert).not.toHaveBeenCalled();

    prisma.user.findFirst.mockResolvedValueOnce(null);
    await expectBusinessError(
      service.markPaid(financeUser, RAFAEL, {
        month: '2026-10',
        paid_at: '2026-11-05',
      }),
      404,
      'USER_NOT_FOUND',
    );
  });

  it('desfazer apaga o registro e loga quem desfez; mês inválido é 400 @spec:AC-489', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);

    await expect(
      service.undoPayout(financeUser, MARIANA, '2026-10'),
    ).resolves.toEqual({
      deleted: true,
    });
    expect(prisma.commissionPayout.deleteMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, userId: MARIANA, month: day('2026-10-01') },
    });
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining(financeUser.userId),
    );

    prisma.commissionPayout.deleteMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.undoPayout(financeUser, MARIANA, '2026-10'),
    ).resolves.toEqual({
      deleted: false,
    });

    await expectBusinessError(
      service.undoPayout(financeUser, MARIANA, '2026-1'),
      400,
      'VALIDATION_ERROR',
    );
    log.mockRestore();
  });

  it('valor do negócio alterado depois do pagamento aparece como divergência @spec:AC-489', async () => {
    prisma.tenantLead.findMany.mockResolvedValueOnce([
      { assignedUserId: VITOR, ticketValue: money('70000.00') },
    ]);
    prisma.salesGoal.findMany.mockResolvedValueOnce([]);

    const month = await service.computeMonth(TENANT_ID, '2026-10');
    const vitor = month.rows.find((row) => row.user.id === VITOR);

    expect(vitor).toMatchObject({
      commission_amount: 2100,
      payout: { amount: 1920, rate: 3, base_amount: 64000 },
      diverged: true,
    });
    // Já pago: não entra na comissão pendente.
    expect(month.totals.pending_amount).toBe(0);
  });

  it('percentual alterado depois do pagamento não muda o mês pago: vale o congelado, sem divergência @spec:AC-493', async () => {
    // Vitor foi pago a 3% e o percentual dele passou para 5% depois.
    prisma.user.findMany.mockResolvedValueOnce([
      { id: VITOR, name: 'Vitor Santos', commissionRate: money('5.00') },
      { id: RAFAEL, name: 'Rafael Nunes', commissionRate: null },
      { id: MARIANA, name: 'Mariana Costa', commissionRate: money('2.00') },
    ]);

    const month = await service.computeMonth(TENANT_ID, '2026-10');
    const vitor = month.rows.find((row) => row.user.id === VITOR);

    expect(vitor).toEqual({
      ...FIXTURE_ROWS.vitor,
      rate: 3,
      commission_amount: 1920,
      diverged: false,
    });
    expect(month.totals.commission_amount).toBe(4770);

    // O mês em aberto segue o percentual novo.
    prisma.commissionPayout.findMany.mockResolvedValueOnce([]);
    prisma.user.findMany.mockResolvedValueOnce([
      { id: VITOR, name: 'Vitor Santos', commissionRate: money('5.00') },
    ]);
    const open = await service.computeMonth(TENANT_ID, '2026-11');
    expect(open.rows.find((row) => row.user.id === VITOR)).toMatchObject({
      rate: 5,
      commission_amount: 3200,
      payout: null,
      diverged: false,
    });

    // Com o percentual congelado, só a mudança de valor diverge.
    prisma.tenantLead.findMany.mockResolvedValueOnce([
      { assignedUserId: VITOR, ticketValue: money('70000.00') },
    ]);
    prisma.salesGoal.findMany.mockResolvedValueOnce([]);
    prisma.user.findMany.mockResolvedValueOnce([
      { id: VITOR, name: 'Vitor Santos', commissionRate: money('5.00') },
    ]);
    const changed = await service.computeMonth(TENANT_ID, '2026-10');
    expect(changed.rows[0]).toMatchObject({
      rate: 3,
      commission_amount: 2100,
      diverged: true,
    });
  });

  it('vendedor excluído com o mês pago continua na linha com o nome congelado e o Desfazer funciona @spec:AC-492', async () => {
    // Os ganhos de Vitor passaram ao substituto (Rafael) e Vitor foi excluído.
    prisma.tenantLead.findMany.mockResolvedValueOnce([
      { assignedUserId: RAFAEL, ticketValue: money('64000.00') },
    ]);
    prisma.salesGoal.findMany.mockResolvedValueOnce([]);
    prisma.user.findMany.mockResolvedValueOnce([
      { id: RAFAEL, name: 'Rafael Nunes', commissionRate: money('2.00') },
    ]);

    const month = await service.computeMonth(TENANT_ID, '2026-10');

    expect(month.rows.map((row) => row.user)).toEqual([
      { id: RAFAEL, name: 'Rafael Nunes' },
      { id: VITOR, name: 'Vitor Santos' },
    ]);
    // O substituto é o responsável hoje: a comissão do ganho transferido é dele.
    expect(month.rows[0]).toMatchObject({
      won_amount: 64000,
      commission_amount: 1280,
      payout: null,
    });
    // O pagamento congelado do excluído não some e não volta como pendente.
    expect(month.rows[1]).toMatchObject({
      rate: 3,
      won_amount: 0,
      commission_amount: 0,
      payout: FIXTURE_ROWS.vitor.payout,
      diverged: true,
    });
    expect(month.totals.pending_amount).toBe(1280);

    // Desfazer não exige o usuário: ele já não existe.
    prisma.user.findFirst.mockResolvedValue(null);
    await expect(
      service.undoPayout(financeUser, VITOR, '2026-10'),
    ).resolves.toEqual({ deleted: true });
    expect(prisma.commissionPayout.deleteMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, userId: VITOR, month: day('2026-10-01') },
    });
    expect(prisma.user.findFirst).not.toHaveBeenCalled();

    // Sem pagamento e sem usuário no tenant: 404.
    prisma.commissionPayout.deleteMany.mockResolvedValueOnce({ count: 0 });
    await expectBusinessError(
      service.undoPayout(financeUser, VITOR, '2026-10'),
      404,
      'USER_NOT_FOUND',
    );
  });

  it('mês pago cujo único ganho saiu de Ganho continua com a linha, o pagamento e a divergência @spec:AC-489', async () => {
    // Vitor não tem meta e o negócio dele saiu de Ganho (wonAt nulo).
    prisma.tenantLead.findMany.mockResolvedValueOnce([]);
    prisma.salesGoal.findMany.mockResolvedValueOnce([]);
    prisma.user.findMany.mockResolvedValueOnce([
      { id: VITOR, name: 'Vitor Santos', commissionRate: money('3.00') },
    ]);

    const month = await service.computeMonth(TENANT_ID, '2026-10');

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: TENANT_ID, id: { in: [VITOR] } },
      }),
    );
    expect(month.rows).toEqual([
      {
        ...FIXTURE_ROWS.vitor,
        won_amount: 0,
        commission_amount: 0,
        diverged: true,
      },
    ]);
    expect(month.totals).toEqual({
      goal_amount: 0,
      won_amount: 0,
      commission_amount: 0,
      pending_amount: 0,
    });
  });
});

describe('FinanceGoalsService', () => {
  let prisma: ReturnType<typeof createPrismaDouble>;
  let goals: FinanceGoalsService;

  beforeEach(() => {
    prisma = createPrismaDouble();
    goals = new FinanceGoalsService(prisma as unknown as PrismaService);
  });

  it('grava a meta do time e do vendedor no 1º dia do mês e apaga com null @spec:AC-488', async () => {
    prisma.teamSalesGoal.upsert.mockResolvedValue({
      amount: money('500000.00'),
    });
    await expect(
      goals.setTeamGoal(TENANT_ID, '2026-10', 500000),
    ).resolves.toEqual({
      month: '2026-10',
      amount: 500000,
    });
    expect(prisma.teamSalesGoal.upsert).toHaveBeenCalledWith({
      where: {
        tenantId_month: { tenantId: TENANT_ID, month: day('2026-10-01') },
      },
      create: {
        tenantId: TENANT_ID,
        month: day('2026-10-01'),
        amount: '500000.00',
      },
      update: { amount: '500000.00' },
      select: { amount: true },
    });

    await expect(
      goals.setTeamGoal(TENANT_ID, '2026-10', null),
    ).resolves.toEqual({
      month: '2026-10',
      amount: null,
    });
    expect(prisma.teamSalesGoal.deleteMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, month: day('2026-10-01') },
    });

    prisma.salesGoal.upsert.mockResolvedValue({ amount: money('150000.00') });
    await expect(
      goals.setUserGoal(TENANT_ID, MARIANA, '2026-10', 150000),
    ).resolves.toEqual({
      user_id: MARIANA,
      month: '2026-10',
      amount: 150000,
    });
    expect(prisma.salesGoal.upsert).toHaveBeenCalledWith({
      where: {
        tenantId_userId_month: {
          tenantId: TENANT_ID,
          userId: MARIANA,
          month: day('2026-10-01'),
        },
      },
      create: {
        tenantId: TENANT_ID,
        userId: MARIANA,
        month: day('2026-10-01'),
        amount: '150000.00',
      },
      update: { amount: '150000.00' },
      select: { amount: true },
    });

    await expect(
      goals.setUserGoal(TENANT_ID, MARIANA, '2026-10', null),
    ).resolves.toEqual({
      user_id: MARIANA,
      month: '2026-10',
      amount: null,
    });
    expect(prisma.salesGoal.deleteMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, userId: MARIANA, month: day('2026-10-01') },
    });
  });

  it('meta de vendedor de outro tenant responde 404 USER_NOT_FOUND @spec:AC-488', async () => {
    prisma.user.findFirst.mockResolvedValueOnce(null);
    await expectBusinessError(
      goals.setUserGoal(TENANT_ID, VITOR, '2026-10', 1000),
      404,
      'USER_NOT_FOUND',
    );
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: { id: VITOR, tenantId: TENANT_ID },
      select: { id: true },
    });
    expect(prisma.salesGoal.upsert).not.toHaveBeenCalled();
  });
});
