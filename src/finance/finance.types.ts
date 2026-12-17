/**
 * Contrato das respostas do Financeiro (ADR-011).
 *
 * Cópia em snake_case de `frontend/src/features/finance/data.ts`: o frontend é
 * o contrato. Mudar um campo aqui sem mudar lá quebra as telas.
 */

/** Status do negócio ganho, derivado das parcelas ativas (ASM-176). */
export const DEAL_BILLING_STATUSES = [
  'A_FATURAR',
  'PARCIAL',
  'FATURADO',
  'VENCIDO',
  'PAGO',
] as const;

export type DealBillingStatus = (typeof DEAL_BILLING_STATUSES)[number];

/** Status gravado da parcela; "Vencida" é derivado do vencimento. */
export type FinanceInvoiceStatus = 'EM_ABERTO' | 'PAGA' | 'CANCELADA';

/** Origem do percentual de comissão. */
export type CommissionRateSource = 'DEFAULT' | 'USER';

export interface FinancePerson {
  id: string;
  name: string;
}

/** Comissão do negócio: `ticket_value × percentual`. */
export interface DealCommission {
  rate: number;
  amount: number;
  source: CommissionRateSource;
  /** O mês da comissão já foi marcado como pago (valor congelado). */
  paid: boolean;
}

/** Linha de `GET /finance/deals` (um negócio ganho). */
export interface WonDeal {
  /** `TenantLead.id`: o mesmo id da gaveta do lead. */
  id: string;
  version: number;
  company_name: string;
  person_type: 'PJ' | 'PF';
  document: string | null;
  seller: FinancePerson | null;
  won_at: string;
  ticket_value: number | null;
  /** Parcelas ativas (não canceladas). */
  invoices_total: number;
  invoices_paid: number;
  invoiced_amount: number;
  received_amount: number;
  /** Vencimento da parcela em aberto mais próxima (`AAAA-MM-DD`). */
  next_due_date: string | null;
  commission: DealCommission;
}

export interface WonDealsPage {
  items: WonDeal[];
  meta: { total: number; page: number; per_page: number };
  totals: { won_amount: number; received_amount: number };
  /** Contagem por aba (`ALL` = todos). */
  counts: Record<DealBillingStatus | 'ALL', number>;
  /** Vendedores com negócio ganho — opções do filtro. */
  sellers: FinancePerson[];
}

export interface FinanceInvoice {
  id: string;
  installment: number;
  invoice_number: string;
  issued_at: string;
  due_date: string;
  amount: number;
  status: FinanceInvoiceStatus;
  paid_at: string | null;
  paid_amount: number | null;
  cancel_reason: string | null;
  notes: string | null;
}

/** `GET /finance/deals/:id/invoices`. */
export interface DealInvoices {
  deal: WonDeal;
  invoices: FinanceInvoice[];
}

/** Pagamento de comissão congelado (linha do mês). */
export interface CommissionPayoutSummary {
  paid_at: string;
  amount: number;
  rate: number;
  base_amount: number;
}

/** Resposta de `POST /finance/commissions/:userId/payouts`. */
export interface CommissionPayoutResponse extends CommissionPayoutSummary {
  user_id: string;
  month: string;
}

/** Linha de vendedor do dashboard e da tela de comissões. */
export interface CommissionRow {
  user: FinancePerson;
  rate: number;
  rate_source: CommissionRateSource;
  goal_amount: number | null;
  won_amount: number;
  commission_amount: number;
  payout: CommissionPayoutSummary | null;
  /** Valor atual diferente do valor pago (FIN_COMISSAO_DIVERGENTE). */
  diverged: boolean;
}

/** `GET /finance/commissions?month=AAAA-MM`. */
export interface CommissionsMonth {
  month: string;
  default_rate: number;
  team_goal: number | null;
  rows: CommissionRow[];
  totals: {
    goal_amount: number;
    won_amount: number;
    commission_amount: number;
    pending_amount: number;
  };
}

/** `GET /dashboard/finance`. */
export interface FinanceDashboard {
  period: { from: string; to: string; label: string };
  kpis: {
    won_amount: number;
    won_count: number;
    to_bill_amount: number;
    to_bill_without_invoice: number;
    partial_count: number;
    receivable_amount: number;
    overdue_installments: number;
    received_amount: number;
    received_installments: number;
  };
  team_goal: { amount: number | null; achieved: number };
  default_rate: number;
  sellers: CommissionRow[];
  commissions: { pending_amount: number; pending_count: number };
  recent: WonDeal[];
}

/** Resposta de `PUT /finance/commission-settings`. */
export interface DefaultRateResponse {
  default_rate: number;
}

/** Resposta de `PUT /finance/commissions/:userId/rate`. */
export interface UserRateResponse {
  user_id: string;
  rate: number;
  rate_source: CommissionRateSource;
}

/** Resposta de `DELETE /finance/commissions/:userId/payouts/:month`. */
export interface UndoPayoutResponse {
  deleted: boolean;
}

/** Resposta de `PUT /finance/goals/team`. */
export interface TeamGoalResponse {
  month: string;
  amount: number | null;
}

/** Resposta de `PUT /finance/goals/:userId`. */
export interface UserGoalResponse extends TeamGoalResponse {
  user_id: string;
}
