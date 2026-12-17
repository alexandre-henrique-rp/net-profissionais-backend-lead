import { Controller, Get, Query, StreamableFile } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { Roles } from '../common/auth/roles.decorator.js';
import {
  ExportWonDealsDto,
  ListWonDealsDto,
} from './dto/list-won-deals.dto.js';
import { FinanceDealsService } from './finance-deals.service.js';
import type { WonDealsPage } from './finance.types.js';

/**
 * Negócios ganhos do Financeiro (`Tela 09-A`, ADR-011).
 *
 * Só leitura: lista com o status derivado das parcelas e exportação. Financeiro
 * e Administrador veem os ganhos de todos os vendedores do tenant.
 */
@ApiTags('finance')
@ApiCookieAuth('np_session')
@Controller('finance')
export class FinanceDealsController {
  constructor(private readonly deals: FinanceDealsService) {}

  @Get('deals')
  @Roles('FINANCEIRO', 'ADMIN')
  @ApiOperation({
    summary: 'Lista os negócios ganhos com o status do faturamento',
    description:
      'Negócios na etapa de ganho (canônica `6_fechado_ganho` ou coluna pessoal ancorada nela), fora da perda e com data do ganho. ' +
      'O status (`A_FATURAR`, `PARCIAL`, `FATURADO`, `VENCIDO`, `PAGO`) é derivado das parcelas ativas e da data de hoje (America/Sao_Paulo). ' +
      '`counts` conta cada aba antes do filtro de `status`; `totals` soma o valor e o recebido dos negócios do filtro; `sellers` traz os responsáveis de todos os negócios ganhos.',
  })
  @ApiResponse({
    status: 200,
    description: 'Página de negócios ganhos (`WonDealsPage`).',
  })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — filtro ou paginação inválida.',
  })
  @ApiResponse({
    status: 401,
    description: '`UNAUTHORIZED` — sessão ausente ou expirada.',
  })
  @ApiResponse({
    status: 403,
    description: '`FORBIDDEN` — perfil sem acesso ao financeiro.',
  })
  async list(
    @CurrentUser() user: AuthUser,
    @Query() query: ListWonDealsDto,
  ): Promise<WonDealsPage> {
    return this.deals.list(user, query);
  }

  @Get('deals/export')
  @Roles('FINANCEIRO', 'ADMIN')
  @ApiProduces('text/csv', 'application/pdf')
  @ApiOperation({
    summary: 'Exporta os negócios ganhos em CSV ou PDF',
    description:
      'Mesmos filtros da lista, sem paginação (até 5000 negócios); `period`/`start_date`/`end_date` recortam a data do ganho quando `period` vem. ' +
      'O CSV traz uma linha por parcela (negócio sem parcela vira uma linha) e o PDF uma linha por negócio. Arquivo `negocios_ganhos_AAAA-MM-DD`.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Arquivo para download (`text/csv` com BOM UTF-8 ou `application/pdf`).',
    content: {
      'text/csv': { schema: { type: 'string', format: 'binary' } },
      'application/pdf': { schema: { type: 'string', format: 'binary' } },
    },
  })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — filtro ou período inválido.',
  })
  @ApiResponse({
    status: 401,
    description: '`UNAUTHORIZED` — sessão ausente ou expirada.',
  })
  @ApiResponse({
    status: 403,
    description: '`FORBIDDEN` — perfil sem acesso ao financeiro.',
  })
  async export(
    @CurrentUser() user: AuthUser,
    @Query() query: ExportWonDealsDto,
  ): Promise<StreamableFile> {
    const file = await this.deals.exportFile(user, query);

    return new StreamableFile(file.buffer, {
      type: file.content_type,
      disposition: `attachment; filename="${file.filename}"`,
      length: file.buffer.length,
    });
  }
}
