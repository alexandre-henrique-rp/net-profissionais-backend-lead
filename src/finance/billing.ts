import { toNumber } from '../dashboard/metrics.js';
import { toDateOnly } from './finance-dates.js';
import type {
  CommissionRateSource,
  DealBillingStatus,
  FinanceInvoice,
  FinanceInvoiceStatus,
  WonDeal,
} from './finance.types.js';

/**
 * Regras de faturamento e comissão (ADR-011, ASM-176).
 *
 * Dinheiro é somado em **centavos inteiros**: somar `0.1 + 0.2` em ponto
 * flutuante daria parcela "a faturar" de um centavo. O status do negócio não é
 * gravado — sai das parcelas e da data de hoje, com a mesma regra do
 * `dealBillingStatusOf` do frontend.
 */

/** Valor em reais → centavos inteiros (nulo/inválido = 0). */
export function toCents(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(value * 100)
    : 0;
}

/** Centavos → reais. */
export function fromCents(cents: number): number {
  return cents / 100;
}

/** Resumo das parcelas que entra na linha do negócio. */
export type InvoiceSummary = Pick<
  WonDeal,
  | 'invoices_total'
  | 'invoices_paid'
  | 'invoiced_amount'
  | 'received_amount'
  | 'next_due_date'
>;

/**
 * Parcela ativa = não cancelada. `invoiced_amount` soma as ativas,
 * `received_amount` soma o que foi recebido nas pagas e `next_due_date` é o
 * vencimento mais próximo das que estão em aberto.
 */
export function summarizeInvoices(
  invoices: readonly FinanceInvoice[],
): InvoiceSummary {
  let total = 0;
  let paid = 0;
  let invoicedCents = 0;
  let receivedCents = 0;
  let nextDue: string | null = null;

  for (const invoice of invoices) {
    if (invoice.status === 'CANCELADA') continue;

    total += 1;
    invoicedCents += toCents(invoice.amount);

    if (invoice.status === 'PAGA') {
      paid += 1;
      receivedCents += toCents(invoice.paid_amount);
      continue;
    }

    if (nextDue === null || invoice.due_date < nextDue) {
      nextDue = invoice.due_date;
    }
  }

  return {
    invoices_total: total,
    invoices_paid: paid,
    invoiced_amount: fromCents(invoicedCents),
    received_amount: fromCents(receivedCents),
    next_due_date: nextDue,
  };
}

/** Status do negócio a partir do resumo das parcelas (cópia do frontend). */
export function dealBillingStatus(
  deal: Pick<
    WonDeal,
    | 'invoices_total'
    | 'invoices_paid'
    | 'invoiced_amount'
    | 'ticket_value'
    | 'next_due_date'
  >,
  today: string,
): DealBillingStatus {
  if (deal.invoices_total === 0) return 'A_FATURAR';

  const hasOpen = deal.invoices_paid < deal.invoices_total;

  if (hasOpen && deal.next_due_date && deal.next_due_date < today) {
    return 'VENCIDO';
  }

  if (toCents(deal.invoiced_amount) < toCents(deal.ticket_value ?? 0)) {
    return 'PARCIAL';
  }

  return hasOpen ? 'FATURADO' : 'PAGO';
}

/** Em aberto com vencimento antes de hoje (vencer hoje ainda não é vencido). */
export function invoiceIsOverdue(
  invoice: Pick<FinanceInvoice, 'status' | 'due_date'>,
  today: string,
): boolean {
  return invoice.status === 'EM_ABERTO' && invoice.due_date < today;
}

/** Percentual próprio do vendedor ou, sem ele, o padrão da corporação. */
export function effectiveRate(
  userRate: number | null | undefined,
  defaultRate: number,
): { rate: number; source: CommissionRateSource } {
  return typeof userRate === 'number' && Number.isFinite(userRate)
    ? { rate: userRate, source: 'USER' }
    : { rate: defaultRate, source: 'DEFAULT' };
}

/**
 * Comissão de um negócio em centavos: `ticket × percentual`, arredondada ao
 * centavo. O percentual vira centésimos de ponto inteiros antes da conta para
 * `2.55%` não carregar erro de ponto flutuante.
 */
export function commissionCents(ticketCents: number, rate: number): number {
  const basisPoints = Math.round(rate * 100);

  return Math.round((ticketCents * basisPoints) / 10_000);
}

/** CNPJ `00.000.000/0000-00`, CPF `000.000.000-00`; outro tamanho sai como veio. */
export function formatDocument(
  value: string | null | undefined,
): string | null {
  const digits = value?.replace(/\D/g, '') ?? '';

  if (digits.length === 14) {
    return digits.replace(
      /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
      '$1.$2.$3/$4-$5',
    );
  }

  if (digits.length === 11) {
    return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  }

  return digits.length > 0 ? digits : null;
}

/** Linha de `DealInvoice` lida do Prisma. */
export interface DealInvoiceRow {
  id: string;
  installment: number;
  invoiceNumber: string;
  issuedAt: Date;
  dueDate: Date;
  amount: unknown;
  status: FinanceInvoiceStatus;
  paidAt: Date | null;
  paidAmount: unknown;
  cancelReason: string | null;
  notes: string | null;
}

/** Seleção Prisma da parcela (o que `toFinanceInvoice` precisa). */
export const DEAL_INVOICE_SELECT = {
  id: true,
  installment: true,
  invoiceNumber: true,
  issuedAt: true,
  dueDate: true,
  amount: true,
  status: true,
  paidAt: true,
  paidAmount: true,
  cancelReason: true,
  notes: true,
} as const;

/** Parcela do Prisma → contrato. */
export function toFinanceInvoice(row: DealInvoiceRow): FinanceInvoice {
  return {
    id: row.id,
    installment: row.installment,
    invoice_number: row.invoiceNumber,
    issued_at: toDateOnly(row.issuedAt),
    due_date: toDateOnly(row.dueDate),
    amount: toNumber(row.amount) ?? 0,
    status: row.status,
    paid_at: row.paidAt ? toDateOnly(row.paidAt) : null,
    paid_amount: toNumber(row.paidAmount),
    cancel_reason: row.cancelReason,
    notes: row.notes,
  };
}

/** Rótulos do status do negócio no CSV/PDF. */
export const DEAL_STATUS_LABELS: Record<DealBillingStatus, string> = {
  A_FATURAR: 'A faturar',
  PARCIAL: 'Parcial',
  FATURADO: 'Faturado',
  VENCIDO: 'Vencido',
  PAGO: 'Pago',
};

/** Rótulos do status da parcela no CSV ("Vencida" é derivado). */
export const INVOICE_STATUS_LABELS: Record<
  FinanceInvoiceStatus | 'VENCIDA',
  string
> = {
  EM_ABERTO: 'Em aberto',
  VENCIDA: 'Vencida',
  PAGA: 'Paga',
  CANCELADA: 'Cancelada',
};

/** Rótulo da parcela já com o "Vencida" derivado. */
export function invoiceStatusLabel(
  invoice: Pick<FinanceInvoice, 'status' | 'due_date'>,
  today: string,
): string {
  return invoiceIsOverdue(invoice, today)
    ? INVOICE_STATUS_LABELS.VENCIDA
    : INVOICE_STATUS_LABELS[invoice.status];
}
