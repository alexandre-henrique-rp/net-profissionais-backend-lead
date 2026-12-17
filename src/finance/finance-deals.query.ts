import { escapeLikeTerm } from '../common/text/ilike.js';
import type { PeriodRange } from '../dashboard/period.js';
import type { Prisma } from '../generated/prisma/client.js';
import { monthRange } from './finance-dates.js';
import { wonDealWhere } from './won-stage.js';

/** Filtros de leitura dos negócios ganhos (lista, exportação e dashboard). */
export interface WonDealsFilters {
  sellerId?: string;
  /** Mês do ganho (`AAAA-MM`, fuso do produto). */
  month?: string;
  q?: string;
  /** Recorte de `wonAt` (período do dashboard ou da exportação). */
  wonRange?: PeriodRange;
}

/**
 * `q` casa razão social, nome fantasia, CNPJ/CPF (a partir de 3 dígitos) e o
 * número da NF de qualquer parcela do negócio.
 */
function searchConditions(term: string): Prisma.TenantLeadWhereInput[] {
  const escaped = escapeLikeTerm(term);
  const digits = term.replace(/\D/g, '');
  const conditions: Prisma.TenantLeadWhereInput[] = [
    { lead: { companyName: { contains: escaped, mode: 'insensitive' } } },
    { lead: { tradeName: { contains: escaped, mode: 'insensitive' } } },
    {
      invoices: {
        some: { invoiceNumber: { contains: escaped, mode: 'insensitive' } },
      },
    },
  ];

  if (digits.length >= 3) {
    conditions.push(
      { lead: { cnpj: { contains: digits } } },
      { lead: { cpf: { contains: digits } } },
    );
  }

  return conditions;
}

/**
 * `where` dos negócios ganhos do tenant com os filtros da tela.
 *
 * Os filtros entram num `AND` para não sobrescrever as chaves da regra de
 * ganho (`wonAt: { not: null }`, `stage`).
 */
export function buildWonDealsWhere(
  tenantId: string,
  filters: WonDealsFilters = {},
): Prisma.TenantLeadWhereInput {
  const and: Prisma.TenantLeadWhereInput[] = [];

  if (filters.sellerId) {
    and.push({ assignedUserId: filters.sellerId });
  }

  if (filters.month) {
    const range = monthRange(filters.month);
    and.push({ wonAt: { gte: range.from, lt: range.toExclusive } });
  }

  if (filters.wonRange) {
    and.push({
      wonAt: { gte: filters.wonRange.from, lte: filters.wonRange.to },
    });
  }

  const term = filters.q?.trim();

  if (term) {
    and.push({ OR: searchConditions(term) });
  }

  const where = wonDealWhere(tenantId);

  return and.length > 0 ? { ...where, AND: and } : where;
}
