import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { Roles } from '../common/auth/roles.decorator.js';
import { CancelInvoiceDto } from './dto/cancel-invoice.dto.js';
import { PayInvoiceDto } from './dto/pay-invoice.dto.js';
import { SaveDealInvoicesDto } from './dto/save-deal-invoices.dto.js';
import { FinanceInvoicesService } from './finance-invoices.service.js';
import type { DealInvoices } from './finance.types.js';

/**
 * Parcelas do negócio ganho (`Dialog Faturamento`, `Dialog Pagamento`).
 *
 * Toda resposta devolve o negócio e as parcelas atualizados (`DealInvoices`),
 * para a tela trocar a `version` sem outra leitura.
 */
@ApiTags('finance')
@ApiCookieAuth('np_session')
@Controller('finance')
export class FinanceInvoicesController {
  constructor(private readonly invoices: FinanceInvoicesService) {}

  @Get('deals/:tenantLeadId/invoices')
  @Roles('FINANCEIRO', 'ADMIN')
  @ApiOperation({
    summary: 'Negócio ganho e todas as parcelas',
    description: 'Inclui as parcelas canceladas, em ordem de parcela.',
  })
  @ApiParam({
    name: 'tenantLeadId',
    description: 'Id do `TenantLead` (o negócio).',
  })
  @ApiResponse({
    status: 200,
    description: 'Negócio e parcelas (`DealInvoices`).',
  })
  @ApiResponse({
    status: 401,
    description: '`UNAUTHORIZED` — sessão ausente ou expirada.',
  })
  @ApiResponse({
    status: 403,
    description: '`FORBIDDEN` — perfil sem acesso ao financeiro.',
  })
  @ApiResponse({
    status: 404,
    description:
      '`LEAD_NOT_FOUND` (lead inexistente ou de outra corporação) ou `DEAL_NOT_WON` (saiu de Ganho).',
  })
  async getInvoices(
    @CurrentUser() user: AuthUser,
    @Param('tenantLeadId') tenantLeadId: string,
  ): Promise<DealInvoices> {
    return this.invoices.getInvoices(user, tenantLeadId);
  }

  @Put('deals/:tenantLeadId/invoices')
  @Roles('FINANCEIRO', 'ADMIN')
  @ApiOperation({
    summary: 'Salva o lote de parcelas em aberto',
    description:
      'Com `id` edita a parcela em aberto, sem `id` cria; a parcela em aberto omitida é apagada. Pagas e canceladas não mudam. ' +
      'Lock otimista pela `version` do negócio, na mesma transação das parcelas.',
  })
  @ApiParam({
    name: 'tenantLeadId',
    description: 'Id do `TenantLead` (o negócio).',
  })
  @ApiResponse({ status: 200, description: 'Negócio e parcelas atualizados.' })
  @ApiResponse({
    status: 400,
    description:
      '`VALIDATION_ERROR` — valor, NF ou data inválida; vencimento antes da emissão.',
  })
  @ApiResponse({
    status: 401,
    description: '`UNAUTHORIZED` — sessão ausente ou expirada.',
  })
  @ApiResponse({
    status: 403,
    description: '`FORBIDDEN` — perfil sem acesso ao financeiro.',
  })
  @ApiResponse({
    status: 404,
    description: '`LEAD_NOT_FOUND` ou `INVOICE_NOT_FOUND`.',
  })
  @ApiResponse({
    status: 409,
    description:
      '`VERSION_CONFLICT` — o faturamento mudou; `INVOICE_NUMBER_TAKEN` — NF de outro negócio.',
  })
  @ApiResponse({
    status: 422,
    description:
      '`DEAL_NOT_WON` — saiu de Ganho; `INVOICE_NOT_OPEN` — parcela paga ou cancelada.',
  })
  async saveInvoices(
    @CurrentUser() user: AuthUser,
    @Param('tenantLeadId') tenantLeadId: string,
    @Body() dto: SaveDealInvoicesDto,
  ): Promise<DealInvoices> {
    return this.invoices.saveInvoices(user, tenantLeadId, dto);
  }

  @Post('invoices/:invoiceId/pay')
  @HttpCode(200)
  @Roles('FINANCEIRO', 'ADMIN')
  @ApiOperation({
    summary: 'Registra o pagamento de uma parcela',
    description:
      'Grava `PAGA`, a data e o valor recebido, e sobe a `version` do negócio.',
  })
  @ApiParam({ name: 'invoiceId', description: 'Id da parcela.' })
  @ApiResponse({ status: 200, description: 'Negócio e parcelas atualizados.' })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — data ou valor inválido.',
  })
  @ApiResponse({
    status: 401,
    description: '`UNAUTHORIZED` — sessão ausente ou expirada.',
  })
  @ApiResponse({
    status: 403,
    description: '`FORBIDDEN` — perfil sem acesso ao financeiro.',
  })
  @ApiResponse({ status: 404, description: '`INVOICE_NOT_FOUND`.' })
  @ApiResponse({
    status: 422,
    description:
      '`DEAL_NOT_WON` — saiu de Ganho; `INVOICE_NOT_OPEN` — parcela não está em aberto.',
  })
  async pay(
    @CurrentUser() user: AuthUser,
    @Param('invoiceId') invoiceId: string,
    @Body() dto: PayInvoiceDto,
  ): Promise<DealInvoices> {
    return this.invoices.payInvoice(user, invoiceId, dto);
  }

  @Post('invoices/:invoiceId/cancel')
  @HttpCode(200)
  @Roles('FINANCEIRO', 'ADMIN')
  @ApiOperation({
    summary: 'Cancela uma parcela com motivo',
    description: 'Grava `CANCELADA` e o motivo, e sobe a `version` do negócio.',
  })
  @ApiParam({ name: 'invoiceId', description: 'Id da parcela.' })
  @ApiResponse({ status: 200, description: 'Negócio e parcelas atualizados.' })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — motivo vazio.',
  })
  @ApiResponse({
    status: 401,
    description: '`UNAUTHORIZED` — sessão ausente ou expirada.',
  })
  @ApiResponse({
    status: 403,
    description: '`FORBIDDEN` — perfil sem acesso ao financeiro.',
  })
  @ApiResponse({ status: 404, description: '`INVOICE_NOT_FOUND`.' })
  @ApiResponse({
    status: 422,
    description:
      '`DEAL_NOT_WON` — saiu de Ganho; `INVOICE_NOT_OPEN` — parcela não está em aberto.',
  })
  async cancel(
    @CurrentUser() user: AuthUser,
    @Param('invoiceId') invoiceId: string,
    @Body() dto: CancelInvoiceDto,
  ): Promise<DealInvoices> {
    return this.invoices.cancelInvoice(user, invoiceId, dto);
  }
}
