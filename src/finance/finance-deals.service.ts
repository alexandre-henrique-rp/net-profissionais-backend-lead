import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { resolvePagination } from '../common/pagination/pagination.js';
import {
  leadDisplayName,
  principalContactSelect,
} from '../common/text/lead-name.js';
import { toNumber } from '../dashboard/metrics.js';
import { resolvePeriod } from '../dashboard/period.js';
import {
  CSV_LINE_BREAK,
  CSV_SEPARATOR,
  UTF8_BOM,
  escapeCsvField,
  formatTicket,
} from '../export/csv.js';
import {
  DEFAULT_EXPORT_FORMAT,
  EXPORT_ROW_LIMIT,
  type ExportFile,
} from '../export/export.types.js';
import { buildTextPdf } from '../export/pdf.js';
import type { Prisma } from '../generated/prisma/client.js';
import { UUID_PATTERN } from '../lead-detail/lead-detail.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  DEAL_INVOICE_SELECT,
  DEAL_STATUS_LABELS,
  commissionCents,
  dealBillingStatus,
  effectiveRate,
  formatDocument,
  fromCents,
  invoiceStatusLabel,
  summarizeInvoices,
  toCents,
  toFinanceInvoice,
} from './billing.js';
import type {
  ExportWonDealsDto,
  ListWonDealsDto,
  WonDealsFiltersDto,
} from './dto/list-won-deals.dto.js';
import {
  formatDateOnlyBR,
  formatInstantBR,
  monthOfInstant,
  monthToDate,
  toDateOnly,
  todayInSaoPaulo,
} from './finance-dates.js';
import {
  buildWonDealsWhere,
  type WonDealsFilters,
} from './finance-deals.query.js';
import { dealNotWon, leadNotFound } from './finance-errors.js';
import {
  DEAL_BILLING_STATUSES,
  type DealBillingStatus,
  type DealCommission,
  type DealInvoices,
  type FinanceInvoice,
  type FinancePerson,
  type WonDeal,
  type WonDealsPage,
} from './finance.types.js';
import { isWonDeal, wonDealWhere } from './won-stage.js';

/** Teto de negócios lidos de uma vez (lista, exportação e dashboard). */
export const WON_DEALS_LIMIT = EXPORT_ROW_LIMIT;

/** Nome quando o lead não tem razão social, fantasia nem contato. */
const UNNAMED_COMPANY = 'Empresa sem nome';

/** Cabeçalho do CSV de negócios ganhos (uma linha por parcela). */
export const WON_DEALS_CSV_HEADER = [
  'Empresa',
  'Documento',
  'Vendedor',
  'Ganho em',
  'Valor do negócio',
  'Status do negócio',
  'Parcela',
  'NF',
  'Emissão',
  'Vencimento',
  'Valor da parcela',
  'Status da parcela',
  'Pago em',
  'Valor recebido',
  'Comissão (%)',
  'Comissão (R$)',
] as const;

/** O que a linha do negócio precisa do `TenantLead`. */
function wonDealSelect(tenantId: string) {
  return {
    id: true,
    version: true,
    status: true,
    wonAt: true,
    ticketValue: true,
    stage: {
      select: {
        code: true,
        isLostStage: true,
        ownerId: true,
        canonicalCode: true,
      },
    },
    assignedUser: { select: { id: true, name: true, commissionRate: true } },
    lead: {
      select: {
        personType: true,
        companyName: true,
        tradeName: true,
        cnpj: true,
        cpf: true,
        contacts: principalContactSelect(tenantId),
      },
    },
    invoices: {
      orderBy: [{ installment: 'asc' as const }, { createdAt: 'asc' as const }],
      select: DEAL_INVOICE_SELECT,
    },
  } satisfies Prisma.TenantLeadSelect;
}

type WonDealRow = Prisma.TenantLeadGetPayload<{
  select: ReturnType<typeof wonDealSelect>;
}>;

/** Negócio ganho já calculado: linha do contrato, parcelas e status. */
export interface LoadedDeal {
  deal: WonDeal;
  invoices: FinanceInvoice[];
  status: DealBillingStatus;
}

/** Percentual congelado de um mês pago, por `vendedor|AAAA-MM`. */
type PayoutRates = Map<string, number>;

function payoutKey(userId: string, month: string): string {
  return `${userId}|${month}`;
}

/** Filtros da query (lista ou exportação) no formato da consulta. */
function filtersOf(dto: WonDealsFiltersDto): WonDealsFilters {
  return { sellerId: dto.seller_id, month: dto.month, q: dto.q };
}

/** `status` ausente ou `ALL` não filtra. */
function filterByStatus(
  rows: readonly LoadedDeal[],
  status: DealBillingStatus | 'ALL' | undefined,
): LoadedDeal[] {
  return !status || status === 'ALL'
    ? [...rows]
    : rows.filter((row) => row.status === status);
}

/** Contagem por aba sobre o conjunto antes do filtro de status. */
function countByStatus(rows: readonly LoadedDeal[]): WonDealsPage['counts'] {
  const counts = { ALL: rows.length } as WonDealsPage['counts'];

  for (const status of DEAL_BILLING_STATUSES) {
    counts[status] = 0;
  }

  for (const row of rows) {
    counts[row.status] += 1;
  }

  return counts;
}

/** Valor monetário do CSV (`1234,50`); vazio quando não há valor. */
function money(value: number | null): string {
  return formatTicket(value);
}

/** Linhas do CSV de um negócio: uma por parcela, ou uma vazia sem parcela. */
function csvLines(row: LoadedDeal, today: string): string[] {
  const { deal } = row;
  const dealFields = [
    escapeCsvField(deal.company_name),
    escapeCsvField(deal.document ?? ''),
    escapeCsvField(deal.seller?.name ?? ''),
    deal.won_at ? formatInstantBR(new Date(deal.won_at)) : '',
    money(deal.ticket_value),
    DEAL_STATUS_LABELS[row.status],
  ];
  const commissionFields = [
    money(deal.commission.rate),
    money(deal.commission.amount),
  ];

  if (row.invoices.length === 0) {
    return [
      [...dealFields, '', '', '', '', '', '', '', '', ...commissionFields].join(
        CSV_SEPARATOR,
      ),
    ];
  }

  return row.invoices.map((invoice) =>
    [
      ...dealFields,
      String(invoice.installment),
      escapeCsvField(invoice.invoice_number),
      formatDateOnlyBR(invoice.issued_at),
      formatDateOnlyBR(invoice.due_date),
      money(invoice.amount),
      invoiceStatusLabel(invoice, today),
      invoice.paid_at ? formatDateOnlyBR(invoice.paid_at) : '',
      money(invoice.paid_amount),
      ...commissionFields,
    ].join(CSV_SEPARATOR),
  );
}

/** CSV completo (BOM + cabeçalho + linhas + CRLF final). */
export function buildWonDealsCsv(
  rows: readonly LoadedDeal[],
  today: string,
): string {
  const lines = [
    WON_DEALS_CSV_HEADER.join(CSV_SEPARATOR),
    ...rows.flatMap((row) => csvLines(row, today)),
  ];

  return `${UTF8_BOM}${lines.join(CSV_LINE_BREAK)}${CSV_LINE_BREAK}`;
}

/** Linha do negócio no PDF. */
export function formatWonDealLine(row: LoadedDeal, index: number): string {
  const { deal } = row;
  const ticket =
    deal.ticket_value === null ? 'Sem valor' : `R$ ${money(deal.ticket_value)}`;
  const won = deal.won_at ? formatInstantBR(new Date(deal.won_at)) : '-';

  return [
    `${index}. ${deal.company_name}`,
    deal.seller?.name ?? 'Sem vendedor',
    `Ganho ${won}`,
    ticket,
    DEAL_STATUS_LABELS[row.status].toUpperCase(),
    `${deal.invoices_paid}/${deal.invoices_total}`,
    `Recebido R$ ${money(deal.received_amount)}`,
  ].join(' | ');
}

/**
 * Negócios ganhos do tenant (ADR-011): lista com status derivado, parcelas e
 * exportação. Toda leitura passa por `wonDealWhere` — o Financeiro nunca vê o
 * que ainda está em negociação.
 */
@Injectable()
export class FinanceDealsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lê os negócios ganhos que casam com os filtros (teto de 5000, ganho mais
   * recente primeiro) e calcula resumo, status e comissão de cada um.
   */
  async loadDeals(
    tenantId: string,
    filters: WonDealsFilters,
    today: string = todayInSaoPaulo(),
  ): Promise<LoadedDeal[]> {
    const rows = await this.prisma.tenantLead.findMany({
      where: buildWonDealsWhere(tenantId, filters),
      select: wonDealSelect(tenantId),
      orderBy: [{ wonAt: 'desc' }, { id: 'asc' }],
      take: WON_DEALS_LIMIT,
    });

    return this.hydrate(tenantId, rows, today);
  }

  /** `GET /finance/deals` (decisão 6 do plano). */
  async list(user: AuthUser, dto: ListWonDealsDto): Promise<WonDealsPage> {
    const { page, limit } = resolvePagination(dto.page, dto.per_page);
    const [rows, sellers] = await Promise.all([
      this.loadDeals(user.tenantId, filtersOf(dto)),
      this.listSellers(user.tenantId),
    ]);
    const filtered = filterByStatus(rows, dto.status);

    let wonCents = 0;
    let receivedCents = 0;

    for (const row of filtered) {
      wonCents += toCents(row.deal.ticket_value);
      receivedCents += toCents(row.deal.received_amount);
    }

    const start = (page - 1) * limit;

    return {
      items: filtered.slice(start, start + limit).map((row) => row.deal),
      meta: { total: filtered.length, page, per_page: limit },
      totals: {
        won_amount: fromCents(wonCents),
        received_amount: fromCents(receivedCents),
      },
      counts: countByStatus(rows),
      sellers,
    };
  }

  /**
   * Negócio + todas as parcelas (inclusive canceladas). Lead inexistente, de
   * outro tenant ou id malformado → 404 `LEAD_NOT_FOUND`; lead fora de Ganho →
   * 404 `DEAL_NOT_WON` (o frontend trata os dois como "saiu de Ganho").
   */
  async findDealInvoices(
    tenantId: string,
    tenantLeadId: string,
  ): Promise<DealInvoices> {
    if (!UUID_PATTERN.test(tenantLeadId)) {
      throw leadNotFound();
    }

    const row = await this.prisma.tenantLead.findFirst({
      where: { id: tenantLeadId, tenantId },
      select: wonDealSelect(tenantId),
    });

    if (!row) {
      throw leadNotFound();
    }

    if (!isWonDeal(row)) {
      throw dealNotWon(404);
    }

    const [loaded] = await this.hydrate(tenantId, [row], todayInSaoPaulo());

    return { deal: loaded.deal, invoices: loaded.invoices };
  }

  /**
   * `GET /finance/deals/export`: os filtros da lista (sem paginação) e, quando
   * vem `period`, o recorte da data do ganho. CSV com uma linha por parcela e
   * PDF com uma linha por negócio (ASM-183).
   */
  async exportFile(
    user: AuthUser,
    dto: ExportWonDealsDto,
  ): Promise<ExportFile> {
    const now = new Date();
    const today = todayInSaoPaulo(now);
    const wonRange = dto.period
      ? resolvePeriod(dto.period, dto.start_date, dto.end_date, now)
      : undefined;
    const rows = filterByStatus(
      await this.loadDeals(
        user.tenantId,
        { ...filtersOf(dto), wonRange },
        today,
      ),
      dto.status,
    );
    const format = dto.format ?? DEFAULT_EXPORT_FORMAT;

    if (format === 'pdf') {
      return {
        buffer: buildTextPdf(
          `Negócios ganhos — ${formatDateOnlyBR(today)}`,
          rows.map((row, index) => formatWonDealLine(row, index + 1)),
        ),
        filename: `negocios_ganhos_${today}.pdf`,
        content_type: 'application/pdf',
      };
    }

    return {
      buffer: Buffer.from(buildWonDealsCsv(rows, today), 'utf8'),
      filename: `negocios_ganhos_${today}.csv`,
      content_type: 'text/csv; charset=utf-8',
    };
  }

  /** Responsáveis de todos os negócios ganhos do tenant (opções do filtro). */
  private async listSellers(tenantId: string): Promise<FinancePerson[]> {
    return this.prisma.user.findMany({
      where: { tenantId, assignedLeads: { some: wonDealWhere(tenantId) } },
      select: { id: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  /** Percentual padrão e meses pagos, depois a linha de cada negócio. */
  private async hydrate(
    tenantId: string,
    rows: readonly WonDealRow[],
    today: string,
  ): Promise<LoadedDeal[]> {
    if (rows.length === 0) {
      return [];
    }

    const [tenant, payouts] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { defaultCommissionRate: true },
      }),
      this.loadPayoutRates(tenantId, rows),
    ]);
    const defaultRate = toNumber(tenant?.defaultCommissionRate) ?? 0;

    return rows.map((row) => {
      const invoices = row.invoices.map(toFinanceInvoice);
      const ticket = toNumber(row.ticketValue);
      const deal: WonDeal = {
        id: row.id,
        version: row.version,
        company_name: leadDisplayName(row.lead) ?? UNNAMED_COMPANY,
        person_type: row.lead.personType,
        document: formatDocument(row.lead.cnpj ?? row.lead.cpf),
        seller: row.assignedUser
          ? { id: row.assignedUser.id, name: row.assignedUser.name }
          : null,
        won_at: row.wonAt ? row.wonAt.toISOString() : '',
        ticket_value: ticket,
        ...summarizeInvoices(invoices),
        commission: dealCommission(row, ticket, defaultRate, payouts),
      };

      return { deal, invoices, status: dealBillingStatus(deal, today) };
    });
  }

  /** Percentual congelado dos pares vendedor × mês do ganho já pagos. */
  private async loadPayoutRates(
    tenantId: string,
    rows: readonly WonDealRow[],
  ): Promise<PayoutRates> {
    const userIds = new Set<string>();
    const months = new Set<string>();

    for (const row of rows) {
      if (row.assignedUser && row.wonAt) {
        userIds.add(row.assignedUser.id);
        months.add(monthOfInstant(row.wonAt));
      }
    }

    const rates: PayoutRates = new Map();

    if (userIds.size === 0) {
      return rates;
    }

    const payouts = await this.prisma.commissionPayout.findMany({
      where: {
        tenantId,
        userId: { in: [...userIds] },
        month: { in: [...months].map(monthToDate) },
      },
      select: { userId: true, month: true, rate: true },
    });

    for (const payout of payouts) {
      rates.set(
        payoutKey(payout.userId, toDateOnly(payout.month).slice(0, 7)),
        toNumber(payout.rate) ?? 0,
      );
    }

    return rates;
  }
}

/**
 * Comissão da linha (decisão 7): percentual do vendedor ou o padrão; no mês já
 * pago vale o percentual congelado no pagamento (ASM-189).
 */
function dealCommission(
  row: WonDealRow,
  ticket: number | null,
  defaultRate: number,
  payouts: PayoutRates,
): DealCommission {
  const current = effectiveRate(
    toNumber(row.assignedUser?.commissionRate),
    defaultRate,
  );
  const frozen =
    row.assignedUser && row.wonAt
      ? payouts.get(payoutKey(row.assignedUser.id, monthOfInstant(row.wonAt)))
      : undefined;
  const rate = frozen ?? current.rate;

  return {
    rate,
    amount: fromCents(commissionCents(toCents(ticket), rate)),
    source: current.source,
    paid: frozen !== undefined,
  };
}
