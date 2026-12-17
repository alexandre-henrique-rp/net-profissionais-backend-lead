import type { AuthUser } from '../common/auth/auth.types.js';
import { resolvePeriod } from '../dashboard/period.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { todayInSaoPaulo } from './finance-dates.js';
import {
  FinanceDealsService,
  WON_DEALS_CSV_HEADER,
} from './finance-deals.service.js';
import { wonDealWhere } from './won-stage.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const RAFAEL = '22222222-2222-4222-8222-222222222222';
const MARIANA = '33333333-3333-4333-8333-333333333333';
const VITOR = '44444444-4444-4444-8444-444444444444';
const DEAL_1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const DEAL_2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const DEAL_3 = 'aaaaaaaa-0000-4000-8000-000000000003';
const DEAL_4 = 'aaaaaaaa-0000-4000-8000-000000000004';

const financeUser: AuthUser = {
  userId: '55555555-5555-4555-8555-555555555555',
  tenantId: TENANT_ID,
  sessionId: 'sess-fin',
  role: 'USUARIO',
  operationalRole: 'FINANCEIRO',
};

/** Chaves de `WonDeal` em `frontend/src/features/finance/data.ts`. */
const WON_DEAL_KEYS = [
  'id',
  'version',
  'company_name',
  'person_type',
  'document',
  'seller',
  'won_at',
  'ticket_value',
  'invoices_total',
  'invoices_paid',
  'invoiced_amount',
  'received_amount',
  'next_due_date',
  'commission',
].sort();

/** Chaves de `WonDealsPage` no frontend. */
const WON_DEALS_PAGE_KEYS = [
  'items',
  'meta',
  'totals',
  'counts',
  'sellers',
].sort();

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

function invoiceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'bbbbbbbb-0000-4000-8000-000000000001',
    installment: 1,
    invoiceNumber: '1.270',
    issuedAt: day('2026-10-02'),
    dueDate: day('2099-11-02'),
    amount: new Prisma.Decimal('16000.00'),
    status: 'EM_ABERTO',
    paidAt: null,
    paidAmount: null,
    cancelReason: null,
    notes: null,
    ...overrides,
  };
}

function dealRow(overrides: Record<string, unknown> = {}) {
  return {
    id: DEAL_1,
    version: 3,
    status: 'CLAIMED',
    wonAt: new Date('2026-10-14T15:00:00.000Z'),
    ticketValue: new Prisma.Decimal('42000.00'),
    stage: {
      code: '6_fechado_ganho',
      isLostStage: false,
      ownerId: null,
      canonicalCode: '6_fechado_ganho',
    },
    assignedUser: { id: RAFAEL, name: 'Rafael Nunes', commissionRate: null },
    lead: {
      personType: 'PJ',
      companyName: 'Solar Tech Engenharia LTDA',
      tradeName: null,
      cnpj: '33456789000102',
      cpf: null,
      contacts: [],
    },
    invoices: [],
    ...overrides,
  };
}

function createPrismaDouble() {
  return {
    tenantLead: { findMany: vi.fn(), findFirst: vi.fn() },
    tenant: {
      findUnique: vi.fn().mockResolvedValue({
        defaultCommissionRate: new Prisma.Decimal('0.00'),
      }),
    },
    user: {
      findMany: vi
        .fn()
        .mockResolvedValue([{ id: RAFAEL, name: 'Rafael Nunes' }]),
    },
    commissionPayout: { findMany: vi.fn().mockResolvedValue([]) },
  };
}

/** `where` da última leitura de negócios. */
function lastWhere(prisma: ReturnType<typeof createPrismaDouble>) {
  const calls = prisma.tenantLead.findMany.mock.calls;
  return (calls[calls.length - 1][0] as { where: Prisma.TenantLeadWhereInput })
    .where;
}

describe('FinanceDealsService', () => {
  let prisma: ReturnType<typeof createPrismaDouble>;
  let service: FinanceDealsService;

  beforeEach(() => {
    prisma = createPrismaDouble();
    service = new FinanceDealsService(prisma as unknown as PrismaService);
  });

  it('devolve a página no formato WonDealsPage do frontend, só com negócios ganhos @spec:AC-478', async () => {
    prisma.tenantLead.findMany.mockResolvedValue([dealRow()]);

    const page = await service.list(financeUser, { page: 1, per_page: 1 });

    expect(Object.keys(page).sort()).toEqual(WON_DEALS_PAGE_KEYS);
    expect(Object.keys(page.items[0]).sort()).toEqual(WON_DEAL_KEYS);
    expect(page).toEqual({
      items: [
        {
          id: DEAL_1,
          version: 3,
          company_name: 'Solar Tech Engenharia LTDA',
          person_type: 'PJ',
          document: '33.456.789/0001-02',
          seller: { id: RAFAEL, name: 'Rafael Nunes' },
          won_at: '2026-10-14T15:00:00.000Z',
          ticket_value: 42000,
          invoices_total: 0,
          invoices_paid: 0,
          invoiced_amount: 0,
          received_amount: 0,
          next_due_date: null,
          commission: { rate: 0, amount: 0, source: 'DEFAULT', paid: false },
        },
      ],
      meta: { total: 1, page: 1, per_page: 1 },
      totals: { won_amount: 42000, received_amount: 0 },
      counts: {
        ALL: 1,
        A_FATURAR: 1,
        PARCIAL: 0,
        FATURADO: 0,
        VENCIDO: 0,
        PAGO: 0,
      },
      sellers: [{ id: RAFAEL, name: 'Rafael Nunes' }],
    });

    // Sem filtros, a leitura é exatamente a regra de negócio ganho do tenant.
    expect(prisma.tenantLead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: wonDealWhere(TENANT_ID),
        orderBy: [{ wonAt: 'desc' }, { id: 'asc' }],
        take: 5000,
      }),
    );
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: TENANT_ID,
          assignedLeads: { some: wonDealWhere(TENANT_ID) },
        },
      }),
    );
  });

  it('pagina em memória e usa o padrão de 20 por página @spec:AC-478', async () => {
    prisma.tenantLead.findMany.mockResolvedValue([
      dealRow({ id: DEAL_1 }),
      dealRow({ id: DEAL_2 }),
      dealRow({ id: DEAL_3 }),
    ]);

    const second = await service.list(financeUser, { page: 2, per_page: 1 });
    expect(second.items.map((item) => item.id)).toEqual([DEAL_2]);
    expect(second.meta).toEqual({ total: 3, page: 2, per_page: 1 });

    const all = await service.list(financeUser, {});
    expect(all.meta).toEqual({ total: 3, page: 1, per_page: 20 });
    expect(all.items).toHaveLength(3);
  });

  it('deriva o status, conta todas as abas e lista só o filtro pedido @spec:AC-479', async () => {
    prisma.tenantLead.findMany.mockResolvedValue([
      // A faturar: sem parcela.
      dealRow({ id: DEAL_1 }),
      // Vencido: parcela em aberto com vencimento no passado.
      dealRow({
        id: DEAL_2,
        ticketValue: new Prisma.Decimal('74000.00'),
        invoices: [
          invoiceRow({
            amount: new Prisma.Decimal('37000.00'),
            dueDate: day('2020-01-02'),
          }),
          invoiceRow({
            id: 'inv-2b',
            installment: 2,
            amount: new Prisma.Decimal('37000.00'),
          }),
        ],
      }),
      // Parcial: faturou 32 mil de 48 mil.
      dealRow({
        id: DEAL_3,
        ticketValue: new Prisma.Decimal('48000.00'),
        invoices: [
          invoiceRow({
            status: 'PAGA',
            paidAt: day('2026-11-01'),
            paidAmount: new Prisma.Decimal('16000.00'),
          }),
          invoiceRow({ id: 'inv-3b', installment: 2 }),
        ],
      }),
      // Pago: tudo faturado e recebido.
      dealRow({
        id: DEAL_4,
        ticketValue: new Prisma.Decimal('16000.00'),
        invoices: [
          invoiceRow({
            status: 'PAGA',
            paidAt: day('2026-11-01'),
            paidAmount: new Prisma.Decimal('16000.00'),
          }),
        ],
      }),
    ]);

    const vencidos = await service.list(financeUser, { status: 'VENCIDO' });

    expect(vencidos.counts).toEqual({
      ALL: 4,
      A_FATURAR: 1,
      PARCIAL: 1,
      FATURADO: 0,
      VENCIDO: 1,
      PAGO: 1,
    });
    expect(vencidos.items.map((item) => item.id)).toEqual([DEAL_2]);
    expect(vencidos.meta.total).toBe(1);
    expect(vencidos.totals).toEqual({ won_amount: 74000, received_amount: 0 });
    expect(vencidos.items[0]).toMatchObject({
      invoices_total: 2,
      invoices_paid: 0,
      invoiced_amount: 74000,
      next_due_date: '2020-01-02',
    });

    const todos = await service.list(financeUser, { status: 'ALL' });
    expect(todos.items).toHaveLength(4);
    expect(todos.totals).toEqual({
      won_amount: 180000,
      received_amount: 32000,
    });
  });

  it('leva vendedor, mês do ganho e busca para o where, sem perder a regra de ganho @spec:AC-479', async () => {
    prisma.tenantLead.findMany.mockResolvedValue([]);

    await service.list(financeUser, {
      seller_id: RAFAEL,
      month: '2026-10',
      q: '33.456',
    });

    const where = lastWhere(prisma);
    expect(where).toMatchObject(wonDealWhere(TENANT_ID));
    expect(where.AND).toEqual([
      { assignedUserId: RAFAEL },
      {
        wonAt: {
          gte: new Date('2026-10-01T03:00:00.000Z'),
          lt: new Date('2026-11-01T03:00:00.000Z'),
        },
      },
      {
        OR: [
          {
            lead: { companyName: { contains: '33.456', mode: 'insensitive' } },
          },
          { lead: { tradeName: { contains: '33.456', mode: 'insensitive' } } },
          {
            invoices: {
              some: {
                invoiceNumber: { contains: '33.456', mode: 'insensitive' },
              },
            },
          },
          { lead: { cnpj: { contains: '33456' } } },
          { lead: { cpf: { contains: '33456' } } },
        ],
      },
    ]);

    // Termo curto não vira busca por documento; `%` não é curinga.
    await service.list(financeUser, { q: '1%' });
    const curto = lastWhere(prisma).AND as Prisma.TenantLeadWhereInput[];
    expect(curto[0].OR).toHaveLength(3);
    expect(curto[0].OR?.[0]).toEqual({
      lead: { companyName: { contains: '1\\%', mode: 'insensitive' } },
    });
  });

  it('calcula a comissão com o percentual do vendedor, o padrão ou o congelado no mês pago @spec:AC-480', async () => {
    prisma.tenant.findUnique.mockResolvedValue({
      defaultCommissionRate: new Prisma.Decimal('1.50'),
    });
    prisma.commissionPayout.findMany.mockResolvedValue([
      {
        userId: VITOR,
        month: day('2026-10-01'),
        rate: new Prisma.Decimal('3.00'),
      },
    ]);
    prisma.tenantLead.findMany.mockResolvedValue([
      dealRow({ id: DEAL_1 }),
      dealRow({
        id: DEAL_2,
        ticketValue: new Prisma.Decimal('74000.00'),
        assignedUser: {
          id: MARIANA,
          name: 'Mariana Costa',
          commissionRate: new Prisma.Decimal('2.00'),
        },
      }),
      dealRow({
        id: DEAL_3,
        ticketValue: new Prisma.Decimal('64000.00'),
        assignedUser: {
          id: VITOR,
          name: 'Vitor Santos',
          commissionRate: new Prisma.Decimal('2.00'),
        },
      }),
      dealRow({ id: DEAL_4, assignedUser: null }),
    ]);

    const page = await service.list(financeUser, {});
    const commission = Object.fromEntries(
      page.items.map((item) => [item.id, item.commission]),
    );

    expect(commission[DEAL_1]).toEqual({
      rate: 1.5,
      amount: 630,
      source: 'DEFAULT',
      paid: false,
    });
    expect(commission[DEAL_2]).toEqual({
      rate: 2,
      amount: 1480,
      source: 'USER',
      paid: false,
    });
    // Mês pago: vale o percentual congelado no pagamento (ASM-189).
    expect(commission[DEAL_3]).toEqual({
      rate: 3,
      amount: 1920,
      source: 'USER',
      paid: true,
    });
    // Sem vendedor: padrão da corporação e nunca pago.
    expect(commission[DEAL_4]).toEqual({
      rate: 1.5,
      amount: 630,
      source: 'DEFAULT',
      paid: false,
    });
    expect(page.items.find((item) => item.id === DEAL_4)?.seller).toBeNull();

    expect(prisma.commissionPayout.findMany).toHaveBeenCalledWith({
      where: {
        tenantId: TENANT_ID,
        userId: { in: [RAFAEL, MARIANA, VITOR] },
        month: { in: [day('2026-10-01')] },
      },
      select: { userId: true, month: true, rate: true },
    });
  });

  it('a comissão padrão de 0% zera o valor sem esconder o negócio @spec:AC-480', async () => {
    prisma.tenantLead.findMany.mockResolvedValue([dealRow()]);

    const page = await service.list(financeUser, {});

    expect(page.items[0].commission).toEqual({
      rate: 0,
      amount: 0,
      source: 'DEFAULT',
      paid: false,
    });
  });

  describe('exportação', () => {
    const galpao = () =>
      dealRow({
        id: DEAL_2,
        ticketValue: new Prisma.Decimal('74000.00'),
        lead: {
          personType: 'PJ',
          companyName: 'Galpão Logístico BR',
          tradeName: null,
          cnpj: '33456789000102',
          cpf: null,
          contacts: [],
        },
        invoices: [
          invoiceRow({
            amount: new Prisma.Decimal('37000.00'),
            status: 'PAGA',
            paidAt: day('2026-11-01'),
            paidAmount: new Prisma.Decimal('37000.00'),
          }),
          invoiceRow({
            id: 'inv-2b',
            installment: 2,
            invoiceNumber: '=1+1',
            amount: new Prisma.Decimal('37000.00'),
            dueDate: day('2099-12-02'),
          }),
        ],
      });

    it('gera o CSV com uma linha por parcela e o negócio sem parcela numa linha só @spec:AC-481', async () => {
      prisma.tenantLead.findMany.mockResolvedValue([galpao(), dealRow()]);

      const file = await service.exportFile(financeUser, { format: 'csv' });
      const text = file.buffer.toString('utf8');
      const lines = text.slice(1).split('\r\n');

      expect(text.startsWith('\uFEFF')).toBe(true);
      expect(text.endsWith('\r\n')).toBe(true);
      expect(file.content_type).toBe('text/csv; charset=utf-8');
      expect(file.filename).toBe(`negocios_ganhos_${todayInSaoPaulo()}.csv`);
      expect(lines[0]).toBe(WON_DEALS_CSV_HEADER.join(';'));
      expect(lines[0]).toBe(
        'Empresa;Documento;Vendedor;Ganho em;Valor do negócio;Status do negócio;Parcela;NF;Emissão;Vencimento;Valor da parcela;Status da parcela;Pago em;Valor recebido;Comissão (%);Comissão (R$)',
      );
      expect(lines.slice(1, -1)).toEqual([
        'Galpão Logístico BR;33.456.789/0001-02;Rafael Nunes;14/10/2026;74000,00;Faturado;1;1.270;02/10/2026;02/11/2099;37000,00;Paga;01/11/2026;37000,00;0,00;0,00',
        // A NF vinda do usuário passa pela neutralização de fórmula.
        "Galpão Logístico BR;33.456.789/0001-02;Rafael Nunes;14/10/2026;74000,00;Faturado;2;'=1+1;02/10/2026;02/12/2099;37000,00;Em aberto;;;0,00;0,00",
        'Solar Tech Engenharia LTDA;33.456.789/0001-02;Rafael Nunes;14/10/2026;42000,00;A faturar;;;;;;;;;0,00;0,00',
      ]);
    });

    it('gera o PDF com uma linha por negócio e aplica o filtro de status @spec:AC-481', async () => {
      prisma.tenantLead.findMany.mockResolvedValue([galpao(), dealRow()]);

      const file = await service.exportFile(financeUser, { format: 'pdf' });
      const content = file.buffer.toString('latin1');

      expect(content.startsWith('%PDF-1.4')).toBe(true);
      expect(file.content_type).toBe('application/pdf');
      expect(file.filename).toBe(`negocios_ganhos_${todayInSaoPaulo()}.pdf`);
      expect(content).toContain(
        '1. Galpão Logístico BR | Rafael Nunes | Ganho 14/10/2026 | R$ 74000,00 | FATURADO | 1/2 | Recebido R$ 37000,00',
      );
      expect(content).toContain(
        '2. Solar Tech Engenharia LTDA | Rafael Nunes | Ganho 14/10/2026 | R$ 42000,00 | A FATURAR | 0/0 | Recebido R$ 0,00',
      );

      const csv = await service.exportFile(financeUser, {
        format: 'csv',
        status: 'A_FATURAR',
      });
      const lines = csv.buffer.toString('utf8').split('\r\n');
      expect(lines).toHaveLength(3);
      expect(lines[1]).toMatch(/^Solar Tech Engenharia LTDA;/);
    });

    it('recorta pela data do ganho só quando o período vem @spec:AC-481', async () => {
      prisma.tenantLead.findMany.mockResolvedValue([]);

      await service.exportFile(financeUser, { format: 'csv' });
      expect(lastWhere(prisma)).toEqual(wonDealWhere(TENANT_ID));

      await service.exportFile(financeUser, {
        format: 'csv',
        period: 'custom',
        start_date: '2026-10-01',
        end_date: '2026-10-31',
      });
      const range = resolvePeriod('custom', '2026-10-01', '2026-10-31');
      expect(lastWhere(prisma).AND).toEqual([
        { wonAt: { gte: range.from, lte: range.to } },
      ]);
    });
  });
});
