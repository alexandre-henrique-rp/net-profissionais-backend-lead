import type { AuthUser } from '../common/auth/auth.types.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { FinanceCommissionsService } from './finance-commissions.service.js';
import { FinanceDashboardService } from './finance-dashboard.service.js';
import { todayInSaoPaulo } from './finance-dates.js';
import type {
  FinanceDealsService,
  LoadedDeal,
} from './finance-deals.service.js';
import type {
  CommissionsMonth,
  DealBillingStatus,
  FinanceInvoice,
  WonDeal,
} from './finance.types.js';
import { wonDealConditions } from './won-stage.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';

const financeUser: AuthUser = {
  userId: '55555555-5555-4555-8555-555555555555',
  tenantId: TENANT_ID,
  sessionId: 'sess-fin',
  role: 'USUARIO',
  operationalRole: 'FINANCEIRO',
};

/** Chaves de `FinanceDashboard` (`DASHBOARD_FINANCE` do frontend). */
const DASHBOARD_KEYS = [
  'period',
  'kpis',
  'team_goal',
  'default_rate',
  'sellers',
  'commissions',
  'recent',
].sort();

const KPI_KEYS = [
  'won_amount',
  'won_count',
  'to_bill_amount',
  'to_bill_without_invoice',
  'partial_count',
  'receivable_amount',
  'overdue_installments',
  'received_amount',
  'received_installments',
].sort();

function invoice(overrides: Partial<FinanceInvoice> = {}): FinanceInvoice {
  return {
    id: 'inv',
    installment: 1,
    invoice_number: '1.270',
    issued_at: '2026-10-02',
    due_date: '2099-11-02',
    amount: 16000,
    status: 'EM_ABERTO',
    paid_at: null,
    paid_amount: null,
    cancel_reason: null,
    notes: null,
    ...overrides,
  };
}

/** Negócio já calculado, com o resumo coerente com as parcelas. */
function loaded(
  id: string,
  ticket: number | null,
  status: DealBillingStatus,
  invoices: FinanceInvoice[] = [],
): LoadedDeal {
  const active = invoices.filter((item) => item.status !== 'CANCELADA');
  const deal: WonDeal = {
    id,
    version: 1,
    company_name: `Empresa ${id}`,
    person_type: 'PJ',
    document: null,
    seller: null,
    won_at: '2026-10-14T15:00:00.000Z',
    ticket_value: ticket,
    invoices_total: active.length,
    invoices_paid: active.filter((item) => item.status === 'PAGA').length,
    invoiced_amount: active.reduce((sum, item) => sum + item.amount, 0),
    received_amount: active.reduce(
      (sum, item) => sum + (item.paid_amount ?? 0),
      0,
    ),
    next_due_date: null,
    commission: { rate: 0, amount: 0, source: 'DEFAULT', paid: false },
  };
  return { deal, invoices, status };
}

const COMMISSIONS: CommissionsMonth = {
  month: '2026-10',
  default_rate: 0,
  team_goal: 500000,
  rows: [
    {
      user: { id: 'user-mariana', name: 'Mariana Costa' },
      rate: 2,
      rate_source: 'USER',
      goal_amount: 150000,
      won_amount: 142500,
      commission_amount: 2850,
      payout: null,
      diverged: false,
    },
    {
      user: { id: 'user-seller', name: 'Rafael Nunes' },
      rate: 0,
      rate_source: 'DEFAULT',
      goal_amount: 200000,
      won_amount: 190000,
      commission_amount: 0,
      payout: null,
      diverged: false,
    },
    {
      user: { id: 'user-vitor', name: 'Vitor Santos' },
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
  ],
  totals: {
    goal_amount: 350000,
    won_amount: 396500,
    commission_amount: 4770,
    pending_amount: 2850,
  },
};

/** Coorte do período, do ganho mais recente para o mais antigo. */
const COHORT: LoadedDeal[] = [
  loaded('d1', 42000, 'A_FATURAR'),
  loaded('d2', 74000, 'VENCIDO', [
    invoice({ amount: 37000, due_date: '2020-01-02' }),
    invoice({ id: 'inv-2b', installment: 2, amount: 37000 }),
  ]),
  loaded('d3', 48000, 'PARCIAL', [
    invoice({ status: 'PAGA', paid_at: '2026-10-10', paid_amount: 16000 }),
    invoice({ id: 'inv-3b', installment: 2 }),
    invoice({
      id: 'inv-3c',
      installment: 3,
      status: 'CANCELADA',
      due_date: '2020-01-01',
    }),
  ]),
  loaded('d4', 16000, 'PAGO', [
    invoice({ status: 'PAGA', paid_at: '2026-10-11', paid_amount: 16000 }),
  ]),
  loaded('d5', 1000, 'A_FATURAR'),
  loaded('d6', null, 'A_FATURAR'),
  loaded('d7', 2000, 'A_FATURAR'),
];

describe('FinanceDashboardService', () => {
  let prisma: { dealInvoice: { findMany: ReturnType<typeof vi.fn> } };
  let deals: { loadDeals: ReturnType<typeof vi.fn> };
  let commissions: { computeMonth: ReturnType<typeof vi.fn> };
  let service: FinanceDashboardService;

  beforeEach(() => {
    prisma = {
      dealInvoice: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            { paidAmount: 16000 },
            { paidAmount: 16000 },
            { paidAmount: 500.5 },
          ]),
      },
    };
    deals = { loadDeals: vi.fn().mockResolvedValue(COHORT) };
    commissions = { computeMonth: vi.fn().mockResolvedValue(COMMISSIONS) };
    service = new FinanceDashboardService(
      prisma as unknown as PrismaService,
      deals as unknown as FinanceDealsService,
      commissions as unknown as FinanceCommissionsService,
    );
  });

  it('soma a coorte do período, o recebido por paid_at e a meta e comissões do mês @spec:AC-490', async () => {
    const now = new Date(2026, 9, 20, 12, 0, 0);
    const dashboard = await service.getDashboard(
      financeUser,
      { period: 'this_month' },
      now,
    );

    expect(Object.keys(dashboard).sort()).toEqual(DASHBOARD_KEYS);
    expect(Object.keys(dashboard.kpis).sort()).toEqual(KPI_KEYS);
    expect(dashboard).toEqual({
      period: { from: '2026-10-01', to: '2026-10-31', label: 'Mês corrente' },
      kpis: {
        won_amount: 183000,
        won_count: 7,
        to_bill_amount: 61000,
        to_bill_without_invoice: 4,
        partial_count: 1,
        receivable_amount: 90000,
        overdue_installments: 1,
        received_amount: 32500.5,
        received_installments: 3,
      },
      team_goal: { amount: 500000, achieved: 396500 },
      default_rate: 0,
      sellers: COMMISSIONS.rows,
      commissions: { pending_amount: 2850, pending_count: 1 },
      // Até 5 ganhos do período que ainda não estão pagos, mais recentes primeiro.
      recent: ['d1', 'd2', 'd3', 'd5', 'd6'].map(
        (id) => COHORT.find((row) => row.deal.id === id)?.deal,
      ),
    });

    // As bordas do período são os dias de São Paulo (ASM-193).
    expect(deals.loadDeals).toHaveBeenCalledWith(
      TENANT_ID,
      {
        wonRange: {
          from: new Date('2026-10-01T00:00:00.000-03:00'),
          to: new Date('2026-10-31T23:59:59.999-03:00'),
        },
      },
      todayInSaoPaulo(now),
    );
    expect(prisma.dealInvoice.findMany).toHaveBeenCalledWith({
      where: {
        tenantId: TENANT_ID,
        status: 'PAGA',
        paidAt: {
          gte: new Date('2026-10-01T00:00:00.000Z'),
          lte: new Date('2026-10-31T00:00:00.000Z'),
        },
        tenantLead: wonDealConditions(),
      },
      select: { paidAmount: true },
    });
    expect(commissions.computeMonth).toHaveBeenCalledWith(TENANT_ID, '2026-10');
  });

  it('com o servidor em UTC, o período sai em São Paulo e bate com o mês da meta e das comissões @spec:AC-494', async () => {
    const previousTz = process.env.TZ;
    process.env.TZ = 'UTC';
    try {
      // 31/10/2026 às 22:00 em São Paulo = 01/11/2026 01:00 UTC.
      const now = new Date('2026-11-01T01:00:00.000Z');
      expect(now.getUTCMonth()).toBe(10);
      expect(now.getMonth()).toBe(10);

      const dashboard = await service.getDashboard(
        financeUser,
        { period: 'this_month' },
        now,
      );

      expect(dashboard.period).toEqual({
        from: '2026-10-01',
        to: '2026-10-31',
        label: 'Mês corrente',
      });
      expect(deals.loadDeals).toHaveBeenCalledWith(
        TENANT_ID,
        {
          wonRange: {
            from: new Date('2026-10-01T03:00:00.000Z'),
            to: new Date('2026-11-01T02:59:59.999Z'),
          },
        },
        '2026-10-31',
      );
      expect(prisma.dealInvoice.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            paidAt: {
              gte: new Date('2026-10-01T00:00:00.000Z'),
              lte: new Date('2026-10-31T00:00:00.000Z'),
            },
          }),
        }),
      );
      expect(commissions.computeMonth).toHaveBeenCalledWith(
        TENANT_ID,
        '2026-10',
      );

      // O personalizado guarda os dias digitados e vira instantes de São Paulo.
      deals.loadDeals.mockClear();
      await service.getDashboard(financeUser, {
        period: 'custom',
        start_date: '2026-10-31',
        end_date: '2026-10-31',
      });
      expect(deals.loadDeals).toHaveBeenCalledWith(
        TENANT_ID,
        {
          wonRange: {
            from: new Date('2026-10-31T03:00:00.000Z'),
            to: new Date('2026-11-01T02:59:59.999Z'),
          },
        },
        expect.any(String),
      );
    } finally {
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    }
  });

  it('a meta e as comissões seguem o mês do fim do período personalizado @spec:AC-490', async () => {
    deals.loadDeals.mockResolvedValueOnce([]);
    prisma.dealInvoice.findMany.mockResolvedValueOnce([]);
    commissions.computeMonth.mockResolvedValueOnce({
      ...COMMISSIONS,
      month: '2026-11',
      team_goal: null,
      rows: [],
      totals: {
        goal_amount: 0,
        won_amount: 0,
        commission_amount: 0,
        pending_amount: 0,
      },
    });

    const dashboard = await service.getDashboard(financeUser, {
      period: 'custom',
      start_date: '2026-09-15',
      end_date: '2026-11-10',
    });

    expect(dashboard.period).toEqual({
      from: '2026-09-15',
      to: '2026-11-10',
      label: 'Personalizado (15/09/2026 – 10/11/2026)',
    });
    expect(commissions.computeMonth).toHaveBeenCalledWith(TENANT_ID, '2026-11');
    expect(dashboard.team_goal).toEqual({ amount: null, achieved: 0 });
    expect(dashboard.kpis).toEqual({
      won_amount: 0,
      won_count: 0,
      to_bill_amount: 0,
      to_bill_without_invoice: 0,
      partial_count: 0,
      receivable_amount: 0,
      overdue_installments: 0,
      received_amount: 0,
      received_installments: 0,
    });
    expect(dashboard.recent).toEqual([]);
  });
});
