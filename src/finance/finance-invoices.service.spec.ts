import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type {
  InvoiceInputDto,
  SaveDealInvoicesDto,
} from './dto/save-deal-invoices.dto.js';
import { FinanceDealsService } from './finance-deals.service.js';
import { FinanceInvoicesService } from './finance-invoices.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const SELLER_ID = '22222222-2222-4222-8222-222222222222';
const DEAL_ID = 'aaaaaaaa-0000-4000-8000-000000000003';
const INV_PAID = 'bbbbbbbb-0000-4000-8000-000000000001';
const INV_OPEN = 'bbbbbbbb-0000-4000-8000-000000000002';
const INV_OPEN_2 = 'bbbbbbbb-0000-4000-8000-000000000003';
const INV_CANCELLED = 'bbbbbbbb-0000-4000-8000-000000000004';

const financeUser: AuthUser = {
  userId: '55555555-5555-4555-8555-555555555555',
  tenantId: TENANT_ID,
  sessionId: 'sess-fin',
  role: 'USUARIO',
  operationalRole: 'FINANCEIRO',
};

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const WON_STAGE = {
  code: '6_fechado_ganho',
  isLostStage: false,
  ownerId: null,
  canonicalCode: '6_fechado_ganho',
};

const OPEN_STAGE = {
  code: '3_proposta',
  isLostStage: false,
  ownerId: null,
  canonicalCode: '3_proposta',
};

function invoiceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: INV_OPEN,
    installment: 2,
    invoiceNumber: '1.270',
    issuedAt: day('2026-10-02'),
    dueDate: day('2099-12-02'),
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
    id: DEAL_ID,
    version: 3,
    status: 'CLAIMED',
    wonAt: new Date('2026-10-14T15:00:00.000Z'),
    ticketValue: new Prisma.Decimal('48000.00'),
    stage: WON_STAGE,
    assignedUser: { id: SELLER_ID, name: 'Rafael Nunes', commissionRate: null },
    lead: {
      personType: 'PJ',
      companyName: 'Construtora Alfa S/A',
      tradeName: null,
      cnpj: '33456789000102',
      cpf: null,
      contacts: [],
    },
    invoices: [
      invoiceRow({
        id: INV_PAID,
        installment: 1,
        dueDate: day('2026-11-02'),
        status: 'PAGA',
        paidAt: day('2026-11-01'),
        paidAmount: new Prisma.Decimal('16000.00'),
      }),
      invoiceRow(),
      invoiceRow({
        id: INV_CANCELLED,
        installment: 3,
        status: 'CANCELADA',
        cancelReason: 'NF errada',
      }),
    ],
    ...overrides,
  };
}

function createPrismaDouble() {
  const tx = {
    tenantLead: {
      findFirst: vi.fn().mockResolvedValue({
        status: 'CLAIMED',
        wonAt: new Date('2026-10-14T15:00:00.000Z'),
        stage: WON_STAGE,
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    dealInvoice: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    $executeRaw: vi.fn().mockResolvedValue(1),
  };
  const prisma = {
    tenantLead: {
      findMany: vi.fn(),
      findFirst: vi.fn().mockResolvedValue(dealRow()),
    },
    tenant: {
      findUnique: vi.fn().mockResolvedValue({
        defaultCommissionRate: new Prisma.Decimal('0.00'),
      }),
    },
    user: { findMany: vi.fn().mockResolvedValue([]) },
    commissionPayout: { findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) =>
      fn(tx),
    ),
  };
  return { prisma, tx };
}

async function expectBusinessError(
  promise: Promise<unknown>,
  status: number,
  code: string,
): Promise<BusinessException> {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BusinessException);
  const businessError = error as BusinessException;
  expect(businessError.getStatus()).toBe(status);
  expect(businessError.code).toBe(code);
  return businessError;
}

/** Uma parcela do lote (a edição da em aberto, por padrão). */
function input(overrides: Partial<InvoiceInputDto> = {}): InvoiceInputDto {
  return {
    id: INV_OPEN,
    installment: 2,
    invoice_number: '1.270',
    issued_at: '2026-10-02',
    due_date: '2026-12-02',
    amount: 20000,
    ...overrides,
  };
}

/** Parcela nova do lote (sem `id`). */
function newInput(overrides: Partial<InvoiceInputDto> = {}): InvoiceInputDto {
  return {
    installment: 3,
    invoice_number: '1.270',
    issued_at: '2026-10-02',
    due_date: '2027-01-02',
    amount: 12000.5,
    ...overrides,
  };
}

function batch(
  overrides: Partial<SaveDealInvoicesDto> = {},
): SaveDealInvoicesDto {
  return { version: 3, invoices: [input(), newInput()], ...overrides };
}

describe('FinanceInvoicesService', () => {
  let prisma: ReturnType<typeof createPrismaDouble>['prisma'];
  let tx: ReturnType<typeof createPrismaDouble>['tx'];
  let service: FinanceInvoicesService;

  beforeEach(() => {
    ({ prisma, tx } = createPrismaDouble());
    const typed = prisma as unknown as PrismaService;
    service = new FinanceInvoicesService(typed, new FinanceDealsService(typed));
  });

  /** Nenhuma parcela foi criada, editada ou apagada. */
  function expectNoInvoiceWrites(): void {
    expect(tx.dealInvoice.updateMany).not.toHaveBeenCalled();
    expect(tx.dealInvoice.deleteMany).not.toHaveBeenCalled();
    expect(tx.dealInvoice.createMany).not.toHaveBeenCalled();
  }

  describe('leitura', () => {
    it('devolve o negócio e todas as parcelas, inclusive as canceladas @spec:AC-482', async () => {
      const result = await service.getInvoices(financeUser, DEAL_ID);

      expect(Object.keys(result).sort()).toEqual(['deal', 'invoices']);
      expect(
        result.invoices.map((invoice) => [invoice.id, invoice.status]),
      ).toEqual([
        [INV_PAID, 'PAGA'],
        [INV_OPEN, 'EM_ABERTO'],
        [INV_CANCELLED, 'CANCELADA'],
      ]);
      expect(result.invoices[2]).toMatchObject({ cancel_reason: 'NF errada' });
      // A cancelada não conta no resumo do negócio.
      expect(result.deal).toMatchObject({
        id: DEAL_ID,
        version: 3,
        company_name: 'Construtora Alfa S/A',
        invoices_total: 2,
        invoices_paid: 1,
        invoiced_amount: 32000,
        received_amount: 16000,
        next_due_date: '2099-12-02',
      });
      expect(prisma.tenantLead.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: DEAL_ID, tenantId: TENANT_ID },
        }),
      );
    });

    it('lead fora de Ganho responde 404 DEAL_NOT_WON; de outro tenant ou id inválido, LEAD_NOT_FOUND @spec:AC-482', async () => {
      prisma.tenantLead.findFirst.mockResolvedValueOnce(
        dealRow({ stage: OPEN_STAGE }),
      );
      await expectBusinessError(
        service.getInvoices(financeUser, DEAL_ID),
        404,
        'DEAL_NOT_WON',
      );

      // Saiu de Ganho e voltou: sem `wonAt` também não é negócio ganho.
      prisma.tenantLead.findFirst.mockResolvedValueOnce(
        dealRow({ wonAt: null }),
      );
      await expectBusinessError(
        service.getInvoices(financeUser, DEAL_ID),
        404,
        'DEAL_NOT_WON',
      );

      prisma.tenantLead.findFirst.mockResolvedValueOnce(null);
      await expectBusinessError(
        service.getInvoices(financeUser, DEAL_ID),
        404,
        'LEAD_NOT_FOUND',
      );

      prisma.tenantLead.findFirst.mockClear();
      await expectBusinessError(
        service.getInvoices(financeUser, 'nao-e-uuid'),
        404,
        'LEAD_NOT_FOUND',
      );
      expect(prisma.tenantLead.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('lote de parcelas', () => {
    beforeEach(() => {
      tx.dealInvoice.findMany.mockResolvedValue([
        { id: INV_PAID, status: 'PAGA', installment: 1 },
        { id: INV_OPEN, status: 'EM_ABERTO', installment: 2 },
        { id: INV_OPEN_2, status: 'EM_ABERTO', installment: 3 },
      ]);
    });

    it('cria, edita e apaga as em aberto na mesma transação que sobe a version @spec:AC-483', async () => {
      const result = await service.saveInvoices(
        financeUser,
        DEAL_ID,
        batch({ notes: 'Boleto' }),
      );

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.tenantLead.updateMany).toHaveBeenCalledWith({
        where: { id: DEAL_ID, tenantId: TENANT_ID, version: 3 },
        data: { version: { increment: 1 } },
      });
      // A em aberto omitida (INV_OPEN_2) é apagada; a paga fica fora pelo status.
      expect(tx.dealInvoice.deleteMany).toHaveBeenCalledWith({
        where: {
          tenantId: TENANT_ID,
          tenantLeadId: DEAL_ID,
          status: 'EM_ABERTO',
          id: { notIn: [INV_OPEN] },
        },
      });
      expect(tx.dealInvoice.updateMany).toHaveBeenCalledWith({
        where: {
          id: INV_OPEN,
          tenantId: TENANT_ID,
          tenantLeadId: DEAL_ID,
          status: 'EM_ABERTO',
        },
        data: {
          installment: 2,
          invoiceNumber: '1.270',
          issuedAt: day('2026-10-02'),
          dueDate: day('2026-12-02'),
          amount: '20000.00',
          notes: 'Boleto',
          updatedByUserId: financeUser.userId,
        },
      });
      expect(tx.dealInvoice.createMany).toHaveBeenCalledWith({
        data: [
          {
            tenantId: TENANT_ID,
            tenantLeadId: DEAL_ID,
            installment: 3,
            invoiceNumber: '1.270',
            issuedAt: day('2026-10-02'),
            dueDate: day('2027-01-02'),
            amount: '12000.50',
            notes: 'Boleto',
            createdByUserId: financeUser.userId,
            updatedByUserId: financeUser.userId,
          },
        ],
      });
      // A resposta é a leitura atualizada do negócio.
      expect(Object.keys(result).sort()).toEqual(['deal', 'invoices']);
    });

    it('sem notes no corpo não mexe na observação; lote vazio apaga todas as em aberto @spec:AC-483', async () => {
      await service.saveInvoices(financeUser, DEAL_ID, batch());
      expect(
        tx.dealInvoice.updateMany.mock.calls[0][0].data,
      ).not.toHaveProperty('notes');

      tx.dealInvoice.deleteMany.mockClear();
      await service.saveInvoices(financeUser, DEAL_ID, batch({ invoices: [] }));
      expect(tx.dealInvoice.deleteMany).toHaveBeenCalledWith({
        where: {
          tenantId: TENANT_ID,
          tenantLeadId: DEAL_ID,
          status: 'EM_ABERTO',
        },
      });
    });

    it('version antiga responde 409 VERSION_CONFLICT sem gravar parcela @spec:AC-483', async () => {
      tx.tenantLead.updateMany.mockResolvedValue({ count: 0 });

      await expectBusinessError(
        service.saveInvoices(financeUser, DEAL_ID, batch({ version: 2 })),
        409,
        'VERSION_CONFLICT',
      );
      expectNoInvoiceWrites();
    });

    it('negócio fora de Ganho responde 422 DEAL_NOT_WON e parcela paga não é editada @spec:AC-483', async () => {
      tx.tenantLead.findFirst.mockResolvedValueOnce({
        status: 'CLAIMED',
        wonAt: null,
        stage: OPEN_STAGE,
      });
      await expectBusinessError(
        service.saveInvoices(financeUser, DEAL_ID, batch()),
        422,
        'DEAL_NOT_WON',
      );

      const paid = batch({
        invoices: [
          input({
            id: INV_PAID,
            installment: 1,
            due_date: '2026-11-02',
            amount: 1,
          }),
        ],
      });
      const error = await expectBusinessError(
        service.saveInvoices(financeUser, DEAL_ID, paid),
        422,
        'INVOICE_NOT_OPEN',
      );
      expect(error.details).toEqual({ installment: 1 });

      const foreign = batch({
        invoices: [input({ id: 'cccccccc-0000-4000-8000-000000000009' })],
      });
      await expectBusinessError(
        service.saveInvoices(financeUser, DEAL_ID, foreign),
        404,
        'INVOICE_NOT_FOUND',
      );

      expect(tx.tenantLead.updateMany).not.toHaveBeenCalled();
      expectNoInvoiceWrites();
    });

    it('vencimento antes da emissão e data inexistente respondem 400 sem abrir a transação @spec:AC-483', async () => {
      const early = batch({ invoices: [input({ due_date: '2026-10-01' })] });
      const error = await expectBusinessError(
        service.saveInvoices(financeUser, DEAL_ID, early),
        400,
        'VALIDATION_ERROR',
      );
      expect(error.details).toEqual({ installment: 2 });

      const impossible = batch({
        invoices: [input(), newInput({ issued_at: '2026-02-30' })],
      });
      await expectBusinessError(
        service.saveInvoices(financeUser, DEAL_ID, impossible),
        400,
        'VALIDATION_ERROR',
      );

      // Vencer no dia da emissão é aceito.
      const sameDay = batch({ invoices: [input({ due_date: '2026-10-02' })] });
      await service.saveInvoices(financeUser, DEAL_ID, sameDay);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('a mesma NF em parcelas do mesmo negócio passa @spec:AC-484', async () => {
      await service.saveInvoices(financeUser, DEAL_ID, batch());

      expect(tx.dealInvoice.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            tenantId: TENANT_ID,
            invoiceNumber: { in: ['1.270'] },
            tenantLeadId: { not: DEAL_ID },
          },
        }),
      );
      expect(tx.dealInvoice.createMany).toHaveBeenCalled();
    });

    it('cada NF do lote trava (tenant, NF) na transação antes da conferência, em ordem fixa @spec:AC-484', async () => {
      const order: string[] = [];
      tx.$executeRaw.mockImplementation(async () => {
        order.push('lock');
        return 1;
      });
      tx.dealInvoice.findFirst.mockImplementation(async () => {
        order.push('check');
        return null;
      });
      await service.saveInvoices(
        financeUser,
        DEAL_ID,
        batch({
          invoices: [
            input({ invoice_number: '1.271' }),
            newInput({ invoice_number: '1.270' }),
            newInput({ invoice_number: '1.271', installment: 4 }),
          ],
        }),
      );
      expect(order).toEqual(['lock', 'lock', 'check']);
      const [first, second] = tx.$executeRaw.mock.calls;
      expect(first[0].join('?')).toContain('pg_advisory_xact_lock(hashtext(');
      expect(first[1]).toBe(`finance-invoice-number:${TENANT_ID}:1.270`);
      expect(second[1]).toBe(`finance-invoice-number:${TENANT_ID}:1.271`);
    });
    it('NF de outro negócio do tenant responde 409 INVOICE_NUMBER_TAKEN com a empresa @spec:AC-484', async () => {
      tx.dealInvoice.findFirst.mockResolvedValue({
        invoiceNumber: '1.270',
        tenantLead: {
          lead: {
            personType: 'PJ',
            companyName: 'Metalúrgica Sul LTDA',
            tradeName: null,
            contacts: [],
          },
        },
      });

      const error = await expectBusinessError(
        service.saveInvoices(financeUser, DEAL_ID, batch()),
        409,
        'INVOICE_NUMBER_TAKEN',
      );

      expect(error.details).toEqual({
        invoice_number: '1.270',
        company_name: 'Metalúrgica Sul LTDA',
      });
      expect(tx.tenantLead.updateMany).not.toHaveBeenCalled();
      expectNoInvoiceWrites();
    });
  });

  describe('pagar e cancelar', () => {
    const openInvoice = {
      installment: 2,
      status: 'EM_ABERTO',
      tenantLeadId: DEAL_ID,
      tenantLead: {
        status: 'CLAIMED',
        wonAt: new Date('2026-10-14T15:00:00.000Z'),
        stage: WON_STAGE,
      },
    };

    it('pagar grava PAGA com data e valor e sobe a version do negócio @spec:AC-485', async () => {
      tx.dealInvoice.findFirst.mockResolvedValue(openInvoice);

      const result = await service.payInvoice(financeUser, INV_OPEN, {
        paid_at: '2026-11-01',
        paid_amount: 16000,
        notes: 'Pix',
      });

      expect(tx.dealInvoice.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: INV_OPEN, tenantId: TENANT_ID },
        }),
      );
      expect(tx.dealInvoice.updateMany).toHaveBeenCalledWith({
        where: { id: INV_OPEN, tenantId: TENANT_ID, status: 'EM_ABERTO' },
        data: {
          status: 'PAGA',
          paidAt: day('2026-11-01'),
          paidAmount: '16000.00',
          notes: 'Pix',
          updatedByUserId: financeUser.userId,
        },
      });
      expect(tx.tenantLead.updateMany).toHaveBeenCalledWith({
        where: { id: DEAL_ID, tenantId: TENANT_ID },
        data: { version: { increment: 1 } },
      });
      expect(Object.keys(result).sort()).toEqual(['deal', 'invoices']);
    });

    it('cancelar grava CANCELADA com o motivo e sobe a version @spec:AC-485', async () => {
      tx.dealInvoice.findFirst.mockResolvedValue(openInvoice);

      await service.cancelInvoice(financeUser, INV_OPEN, {
        reason: 'NF emitida errada',
      });

      expect(tx.dealInvoice.updateMany).toHaveBeenCalledWith({
        where: { id: INV_OPEN, tenantId: TENANT_ID, status: 'EM_ABERTO' },
        data: {
          status: 'CANCELADA',
          cancelReason: 'NF emitida errada',
          updatedByUserId: financeUser.userId,
        },
      });
      expect(tx.tenantLead.updateMany).toHaveBeenCalledWith({
        where: { id: DEAL_ID, tenantId: TENANT_ID },
        data: { version: { increment: 1 } },
      });
    });

    it('parcela que não está em aberto, negócio fora de Ganho ou parcela inexistente são recusados @spec:AC-485', async () => {
      tx.dealInvoice.findFirst.mockResolvedValueOnce({
        ...openInvoice,
        status: 'PAGA',
      });
      await expectBusinessError(
        service.payInvoice(financeUser, INV_PAID, {
          paid_at: '2026-11-01',
          paid_amount: 1,
        }),
        422,
        'INVOICE_NOT_OPEN',
      );

      tx.dealInvoice.findFirst.mockResolvedValueOnce({
        ...openInvoice,
        status: 'CANCELADA',
      });
      await expectBusinessError(
        service.cancelInvoice(financeUser, INV_CANCELLED, {
          reason: 'de novo',
        }),
        422,
        'INVOICE_NOT_OPEN',
      );

      tx.dealInvoice.findFirst.mockResolvedValueOnce({
        ...openInvoice,
        tenantLead: { ...openInvoice.tenantLead, stage: OPEN_STAGE },
      });
      await expectBusinessError(
        service.payInvoice(financeUser, INV_OPEN, {
          paid_at: '2026-11-01',
          paid_amount: 1,
        }),
        422,
        'DEAL_NOT_WON',
      );

      tx.dealInvoice.findFirst.mockResolvedValueOnce(null);
      await expectBusinessError(
        service.payInvoice(financeUser, INV_OPEN, {
          paid_at: '2026-11-01',
          paid_amount: 1,
        }),
        404,
        'INVOICE_NOT_FOUND',
      );

      await expectBusinessError(
        service.cancelInvoice(financeUser, 'nao-e-uuid', { reason: 'x' }),
        404,
        'INVOICE_NOT_FOUND',
      );

      expect(tx.dealInvoice.updateMany).not.toHaveBeenCalled();
      expect(tx.tenantLead.updateMany).not.toHaveBeenCalled();
    });

    it('outra aba pagou no meio: nada muda e a resposta é INVOICE_NOT_OPEN @spec:AC-485', async () => {
      tx.dealInvoice.findFirst.mockResolvedValue(openInvoice);
      tx.dealInvoice.updateMany.mockResolvedValue({ count: 0 });

      await expectBusinessError(
        service.payInvoice(financeUser, INV_OPEN, {
          paid_at: '2026-11-01',
          paid_amount: 1,
        }),
        422,
        'INVOICE_NOT_OPEN',
      );
      expect(tx.tenantLead.updateMany).not.toHaveBeenCalled();
    });
  });
});
