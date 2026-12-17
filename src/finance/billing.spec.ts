import {
  commissionCents,
  dealBillingStatus,
  effectiveRate,
  formatDocument,
  invoiceIsOverdue,
  invoiceStatusLabel,
  summarizeInvoices,
  toCents,
  toFinanceInvoice,
} from './billing.js';
import type { FinanceInvoice } from './finance.types.js';

const TODAY = '2026-10-20';

function invoice(overrides: Partial<FinanceInvoice> = {}): FinanceInvoice {
  return {
    id: 'inv',
    installment: 1,
    invoice_number: '1.270',
    issued_at: '2026-10-02',
    due_date: '2026-11-02',
    amount: 16000,
    status: 'EM_ABERTO',
    paid_at: null,
    paid_amount: null,
    cancel_reason: null,
    notes: null,
    ...overrides,
  };
}

/** Status de um negócio com o ticket e as parcelas dadas. */
function statusOf(ticket: number | null, invoices: FinanceInvoice[]): string {
  return dealBillingStatus(
    { ticket_value: ticket, ...summarizeInvoices(invoices) },
    TODAY,
  );
}

describe('faturamento — status derivado das parcelas', () => {
  it('deriva os cinco status como o frontend e vencer hoje não é vencido @spec:AC-479', () => {
    // Sem parcela ativa (a cancelada não conta) → a faturar.
    expect(statusOf(42000, [])).toBe('A_FATURAR');
    expect(statusOf(42000, [invoice({ status: 'CANCELADA' })])).toBe(
      'A_FATURAR',
    );

    // Em aberto com vencimento antes de hoje → vencido.
    expect(statusOf(32000, [invoice({ due_date: '2026-10-19' })])).toBe(
      'VENCIDO',
    );

    // Vence hoje: ainda não é vencido.
    expect(statusOf(16000, [invoice({ due_date: TODAY })])).toBe('FATURADO');

    // Faturado menos que o valor do negócio → parcial.
    expect(
      statusOf(48000, [
        invoice(),
        invoice({ id: 'b', status: 'PAGA', paid_amount: 16000 }),
      ]),
    ).toBe('PARCIAL');

    // Tudo faturado, ainda com parcela em aberto → faturado.
    expect(
      statusOf(32000, [
        invoice(),
        invoice({ id: 'b', status: 'PAGA', paid_amount: 16000 }),
      ]),
    ).toBe('FATURADO');

    // Tudo faturado e pago → pago. Ticket nulo conta como zero.
    expect(
      statusOf(16000, [invoice({ status: 'PAGA', paid_amount: 16000 })]),
    ).toBe('PAGO');
    expect(statusOf(null, [invoice({ status: 'PAGA', paid_amount: 10 })])).toBe(
      'PAGO',
    );
  });

  it('resume as parcelas ativas em centavos e acha o vencimento mais próximo @spec:AC-479', () => {
    const summary = summarizeInvoices([
      invoice({ id: 'a', amount: 0.1, due_date: '2026-12-02' }),
      invoice({ id: 'b', amount: 0.2, due_date: '2026-11-02' }),
      invoice({
        id: 'c',
        amount: 100,
        status: 'PAGA',
        paid_amount: 99.5,
        due_date: '2026-01-01',
      }),
      invoice({
        id: 'd',
        amount: 500,
        status: 'CANCELADA',
        due_date: '2026-01-01',
      }),
    ]);

    expect(summary).toEqual({
      invoices_total: 3,
      invoices_paid: 1,
      invoiced_amount: 100.3,
      received_amount: 99.5,
      next_due_date: '2026-11-02',
    });
    expect(invoiceIsOverdue(invoice({ due_date: '2026-10-19' }), TODAY)).toBe(
      true,
    );
    expect(invoiceIsOverdue(invoice({ due_date: TODAY }), TODAY)).toBe(false);
    expect(
      invoiceIsOverdue(
        invoice({ due_date: '2026-10-19', status: 'PAGA' }),
        TODAY,
      ),
    ).toBe(false);
    expect(invoiceStatusLabel(invoice({ due_date: '2026-10-19' }), TODAY)).toBe(
      'Vencida',
    );
    expect(invoiceStatusLabel(invoice({ status: 'CANCELADA' }), TODAY)).toBe(
      'Cancelada',
    );
  });
});

describe('faturamento — comissão e formatação', () => {
  it('usa o percentual do vendedor ou o padrão (inclusive 0%) e arredonda ao centavo @spec:AC-480', () => {
    expect(effectiveRate(null, 0)).toEqual({ rate: 0, source: 'DEFAULT' });
    expect(effectiveRate(undefined, 1.5)).toEqual({
      rate: 1.5,
      source: 'DEFAULT',
    });
    expect(effectiveRate(2, 0)).toEqual({ rate: 2, source: 'USER' });
    expect(effectiveRate(0, 3)).toEqual({ rate: 0, source: 'USER' });

    expect(commissionCents(toCents(74000), 2)).toBe(148000);
    expect(commissionCents(toCents(42000), 0)).toBe(0);
    // 123,45 × 2,55% = 3,148… → R$ 3,15.
    expect(commissionCents(toCents(123.45), 2.55)).toBe(315);
  });

  it('formata CNPJ e CPF e converte a parcela do banco para o contrato', () => {
    expect(formatDocument('33456789000102')).toBe('33.456.789/0001-02');
    expect(formatDocument('12345678901')).toBe('123.456.789-01');
    expect(formatDocument(null)).toBeNull();

    expect(
      toFinanceInvoice({
        id: 'inv-1',
        installment: 1,
        invoiceNumber: '1.270',
        issuedAt: new Date('2026-10-02T00:00:00.000Z'),
        dueDate: new Date('2026-11-02T00:00:00.000Z'),
        amount: '16000.00',
        status: 'PAGA',
        paidAt: new Date('2026-11-01T00:00:00.000Z'),
        paidAmount: '16000.00',
        cancelReason: null,
        notes: null,
      }),
    ).toEqual({
      id: 'inv-1',
      installment: 1,
      invoice_number: '1.270',
      issued_at: '2026-10-02',
      due_date: '2026-11-02',
      amount: 16000,
      status: 'PAGA',
      paid_at: '2026-11-01',
      paid_amount: 16000,
      cancel_reason: null,
      notes: null,
    });
  });
});
