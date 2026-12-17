import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import {
  leadDisplayName,
  principalContactSelect,
} from '../common/text/lead-name.js';
import type { Prisma } from '../generated/prisma/client.js';
import { UUID_PATTERN } from '../lead-detail/lead-detail.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CancelInvoiceDto } from './dto/cancel-invoice.dto.js';
import type { PayInvoiceDto } from './dto/pay-invoice.dto.js';
import type {
  InvoiceInputDto,
  SaveDealInvoicesDto,
} from './dto/save-deal-invoices.dto.js';
import { parseDateOnly } from './finance-dates.js';
import { FinanceDealsService } from './finance-deals.service.js';
import {
  dealNotWon,
  financeValidation,
  invoiceNotFound,
  invoiceNotOpen,
  invoiceNumberTaken,
  leadNotFound,
  versionConflict,
} from './finance-errors.js';
import type { DealInvoices } from './finance.types.js';
import { isWonDeal } from './won-stage.js';

/** Campos da etapa que a regra de ganho lê. */
const WON_STAGE_SELECT = {
  code: true,
  isLostStage: true,
  ownerId: true,
  canonicalCode: true,
} as const;

/** Prefixo da trava de transação por NF (`pg_advisory_xact_lock`). */
const INVOICE_NUMBER_LOCK = 'finance-invoice-number';

/** Parcela do lote com as datas já convertidas. */
interface ParsedInvoice {
  id?: string;
  installment: number;
  invoiceNumber: string;
  issuedAt: Date;
  dueDate: Date;
  amount: string;
}

/**
 * Converte e confere as datas do lote: data inexistente (`2026-02-30`) e
 * vencimento antes da emissão são erro do cliente (400 `VALIDATION_ERROR`).
 */
function parseInvoices(items: readonly InvoiceInputDto[]): ParsedInvoice[] {
  return items.map((item) => {
    const issuedAt = parseDateOnly(item.issued_at);
    const dueDate = parseDateOnly(item.due_date);

    if (!issuedAt || !dueDate) {
      throw financeValidation(
        `A parcela ${item.installment} tem uma data que não existe no calendário.`,
        { installment: item.installment },
      );
    }

    if (dueDate.getTime() < issuedAt.getTime()) {
      throw financeValidation(
        `O vencimento da parcela ${item.installment} precisa ser no dia da emissão ou depois.`,
        { installment: item.installment },
      );
    }

    return {
      id: item.id,
      installment: item.installment,
      invoiceNumber: item.invoice_number,
      issuedAt,
      dueDate,
      amount: item.amount.toFixed(2),
    };
  });
}

/** `notes` do corpo: ausente não mexe; texto vazio limpa. */
function notesData(notes: string | undefined): { notes?: string | null } {
  return notes === undefined ? {} : { notes: notes || null };
}

/**
 * Parcelas do negócio ganho (`Dialog Faturamento`, ADR-011).
 *
 * Toda escrita sobe a `version` do negócio na mesma transação: duas pessoas
 * editando o faturamento ao mesmo tempo não se sobrescrevem (ASM-185/186).
 */
@Injectable()
export class FinanceInvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly deals: FinanceDealsService,
  ) {}

  /** `GET /finance/deals/:id/invoices`. */
  async getInvoices(
    user: AuthUser,
    tenantLeadId: string,
  ): Promise<DealInvoices> {
    return this.deals.findDealInvoices(user.tenantId, tenantLeadId);
  }

  /**
   * `PUT /finance/deals/:id/invoices`: o lote substitui as parcelas **em
   * aberto** — com `id` edita, sem `id` cria e a em aberto omitida é apagada.
   * Pagas e canceladas não mudam.
   */
  async saveInvoices(
    user: AuthUser,
    tenantLeadId: string,
    dto: SaveDealInvoicesDto,
  ): Promise<DealInvoices> {
    if (!UUID_PATTERN.test(tenantLeadId)) {
      throw leadNotFound();
    }

    const { tenantId, userId } = user;
    const invoices = parseInvoices(dto.invoices);
    const notes = notesData(dto.notes);

    await this.prisma.$transaction(async (tx) => {
      await this.assertWonDeal(tx, tenantId, tenantLeadId);

      const existing = await tx.dealInvoice.findMany({
        where: { tenantId, tenantLeadId },
        select: { id: true, status: true, installment: true },
      });
      const byId = new Map(existing.map((invoice) => [invoice.id, invoice]));

      for (const invoice of invoices) {
        if (!invoice.id) continue;

        const current = byId.get(invoice.id);

        if (!current) {
          throw invoiceNotFound();
        }

        if (current.status !== 'EM_ABERTO') {
          throw invoiceNotOpen(current.installment);
        }
      }

      await this.assertInvoiceNumbersFree(tx, tenantId, tenantLeadId, invoices);

      const { count } = await tx.tenantLead.updateMany({
        where: { id: tenantLeadId, tenantId, version: dto.version },
        data: { version: { increment: 1 } },
      });

      if (count === 0) {
        throw versionConflict();
      }

      const keptIds = invoices.flatMap((invoice) =>
        invoice.id ? [invoice.id] : [],
      );

      await tx.dealInvoice.deleteMany({
        where: {
          tenantId,
          tenantLeadId,
          status: 'EM_ABERTO',
          ...(keptIds.length > 0 ? { id: { notIn: keptIds } } : {}),
        },
      });

      for (const invoice of invoices) {
        if (!invoice.id) continue;

        await tx.dealInvoice.updateMany({
          where: {
            id: invoice.id,
            tenantId,
            tenantLeadId,
            status: 'EM_ABERTO',
          },
          data: {
            installment: invoice.installment,
            invoiceNumber: invoice.invoiceNumber,
            issuedAt: invoice.issuedAt,
            dueDate: invoice.dueDate,
            amount: invoice.amount,
            ...notes,
            updatedByUserId: userId,
          },
        });
      }

      const created = invoices.filter((invoice) => !invoice.id);

      if (created.length > 0) {
        await tx.dealInvoice.createMany({
          data: created.map((invoice) => ({
            tenantId,
            tenantLeadId,
            installment: invoice.installment,
            invoiceNumber: invoice.invoiceNumber,
            issuedAt: invoice.issuedAt,
            dueDate: invoice.dueDate,
            amount: invoice.amount,
            ...notes,
            createdByUserId: userId,
            updatedByUserId: userId,
          })),
        });
      }
    });

    return this.deals.findDealInvoices(tenantId, tenantLeadId);
  }

  /** `POST /finance/invoices/:id/pay`: grava `PAGA`, a data e o valor recebido. */
  async payInvoice(
    user: AuthUser,
    invoiceId: string,
    dto: PayInvoiceDto,
  ): Promise<DealInvoices> {
    const paidAt = parseDateOnly(dto.paid_at);

    if (!paidAt) {
      throw financeValidation('A data do pagamento não existe no calendário.');
    }

    return this.closeInvoice(user, invoiceId, {
      status: 'PAGA',
      paidAt,
      paidAmount: dto.paid_amount.toFixed(2),
      ...notesData(dto.notes),
    });
  }

  /** `POST /finance/invoices/:id/cancel`: grava `CANCELADA` com o motivo. */
  async cancelInvoice(
    user: AuthUser,
    invoiceId: string,
    dto: CancelInvoiceDto,
  ): Promise<DealInvoices> {
    return this.closeInvoice(user, invoiceId, {
      status: 'CANCELADA',
      cancelReason: dto.reason,
    });
  }

  /** Pagar ou cancelar: só parcela em aberto de negócio ganho; sobe a `version`. */
  private async closeInvoice(
    user: AuthUser,
    invoiceId: string,
    data: Prisma.DealInvoiceUpdateManyMutationInput,
  ): Promise<DealInvoices> {
    if (!UUID_PATTERN.test(invoiceId)) {
      throw invoiceNotFound();
    }

    const { tenantId, userId } = user;

    const tenantLeadId = await this.prisma.$transaction(async (tx) => {
      const invoice = await tx.dealInvoice.findFirst({
        where: { id: invoiceId, tenantId },
        select: {
          installment: true,
          status: true,
          tenantLeadId: true,
          tenantLead: {
            select: {
              status: true,
              wonAt: true,
              stage: { select: WON_STAGE_SELECT },
            },
          },
        },
      });

      if (!invoice) {
        throw invoiceNotFound();
      }

      if (!isWonDeal(invoice.tenantLead)) {
        throw dealNotWon(422);
      }

      if (invoice.status !== 'EM_ABERTO') {
        throw invoiceNotOpen(invoice.installment);
      }

      // `status: EM_ABERTO` no where: se outra aba pagou no meio, nada muda.
      const { count } = await tx.dealInvoice.updateMany({
        where: { id: invoiceId, tenantId, status: 'EM_ABERTO' },
        data: { ...data, updatedByUserId: userId },
      });

      if (count === 0) {
        throw invoiceNotOpen(invoice.installment);
      }

      await tx.tenantLead.updateMany({
        where: { id: invoice.tenantLeadId, tenantId },
        data: { version: { increment: 1 } },
      });

      return invoice.tenantLeadId;
    });

    return this.deals.findDealInvoices(tenantId, tenantLeadId);
  }

  /** Lead do tenant (senão 404) e em Ganho (senão 422 `DEAL_NOT_WON`). */
  private async assertWonDeal(
    tx: Prisma.TransactionClient,
    tenantId: string,
    tenantLeadId: string,
  ): Promise<void> {
    const deal = await tx.tenantLead.findFirst({
      where: { id: tenantLeadId, tenantId },
      select: {
        status: true,
        wonAt: true,
        stage: { select: WON_STAGE_SELECT },
      },
    });

    if (!deal) {
      throw leadNotFound();
    }

    if (!isWonDeal(deal)) {
      throw dealNotWon(422);
    }
  }

  /**
   * A NF pode repetir entre parcelas do mesmo negócio, mas não entre negócios
   * do tenant — em qualquer status, inclusive cancelada (ASM-181, ASM-188).
   *
   * A coluna não tem restrição no banco e a `version` só trava o próprio
   * negócio: cada NF do lote pega uma trava de transação por (tenant, NF)
   * antes da leitura, então dois lotes de negócios diferentes com a mesma NF
   * passam um de cada vez. A ordem fixa das travas evita deadlock.
   */
  private async assertInvoiceNumbersFree(
    tx: Prisma.TransactionClient,
    tenantId: string,
    tenantLeadId: string,
    invoices: readonly ParsedInvoice[],
  ): Promise<void> {
    const numbers = [
      ...new Set(invoices.map((invoice) => invoice.invoiceNumber)),
    ].sort();

    if (numbers.length === 0) {
      return;
    }

    for (const number of numbers) {
      const lockKey = `${INVOICE_NUMBER_LOCK}:${tenantId}:${number}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}::text))`;
    }

    const taken = await tx.dealInvoice.findFirst({
      where: {
        tenantId,
        invoiceNumber: { in: numbers },
        tenantLeadId: { not: tenantLeadId },
      },
      orderBy: { createdAt: 'asc' },
      select: {
        invoiceNumber: true,
        tenantLead: {
          select: {
            lead: {
              select: {
                personType: true,
                companyName: true,
                tradeName: true,
                contacts: principalContactSelect(tenantId),
              },
            },
          },
        },
      },
    });

    if (taken) {
      throw invoiceNumberTaken(
        taken.invoiceNumber,
        leadDisplayName(taken.tenantLead.lead) ?? 'Empresa sem nome',
      );
    }
  }
}
