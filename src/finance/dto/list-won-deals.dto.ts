import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import {
  DASHBOARD_PERIODS,
  type DashboardPeriod,
} from '../../dashboard/period.js';
import {
  EXPORT_FORMATS,
  type ExportFormat,
} from '../../export/export.types.js';
import { MONTH_PATTERN } from '../finance-dates.js';
import {
  DEAL_BILLING_STATUSES,
  type DealBillingStatus,
} from '../finance.types.js';

/** Abas da lista: os 5 status derivados e `ALL` (não filtra). */
export const WON_DEAL_STATUS_FILTERS = [
  ...DEAL_BILLING_STATUSES,
  'ALL',
] as const;

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Filtros comuns à lista e à exportação dos negócios ganhos. */
export class WonDealsFiltersDto {
  @ApiPropertyOptional({
    enum: WON_DEAL_STATUS_FILTERS,
    description: 'Status derivado das parcelas. `ALL` (ou ausente) não filtra.',
    example: 'A_FATURAR',
  })
  @IsOptional()
  @IsIn(WON_DEAL_STATUS_FILTERS)
  status?: DealBillingStatus | 'ALL';

  @ApiPropertyOptional({
    description: 'Id do vendedor responsável pelo negócio.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  seller_id?: string;

  @ApiPropertyOptional({
    description: 'Mês do ganho (`AAAA-MM`, fuso America/Sao_Paulo).',
    example: '2026-10',
  })
  @IsOptional()
  @Matches(MONTH_PATTERN, { message: 'O mês deve estar no formato AAAA-MM.' })
  month?: string;

  @ApiPropertyOptional({
    description:
      'Busca por razão social, nome fantasia, CNPJ/CPF ou número da NF.',
    example: 'solar',
  })
  @IsOptional()
  @Transform(({ value }) => trim(value))
  @IsString()
  @MaxLength(120)
  q?: string;
}

/** Query de `GET /finance/deals`. */
export class ListWonDealsDto extends WonDealsFiltersDto {
  @ApiPropertyOptional({
    description: 'Página (começa em 1).',
    default: 1,
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({
    description: 'Itens por página (máximo 100).',
    default: 20,
    example: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  per_page?: number;
}

/** Query de `GET /finance/deals/export`. */
export class ExportWonDealsDto extends WonDealsFiltersDto {
  @ApiPropertyOptional({
    enum: EXPORT_FORMATS,
    default: 'csv',
    description: 'Formato do arquivo gerado.',
    example: 'csv',
  })
  @IsOptional()
  @IsIn(EXPORT_FORMATS)
  format?: ExportFormat;

  @ApiPropertyOptional({
    enum: DASHBOARD_PERIODS,
    description:
      'Período do ganho (opções do dashboard). Sem `period`, a exportação não recorta por data. `custom` exige `start_date` e `end_date`.',
    example: 'this_month',
  })
  @IsOptional()
  @IsIn(DASHBOARD_PERIODS)
  period?: DashboardPeriod;

  @ApiPropertyOptional({
    description:
      'Início do período (ISO 8601). Obrigatório quando `period=custom`.',
    example: '2026-10-01',
  })
  @IsOptional()
  @IsISO8601()
  start_date?: string;

  @ApiPropertyOptional({
    description:
      'Fim do período (ISO 8601). Obrigatório quando `period=custom`.',
    example: '2026-10-31',
  })
  @IsOptional()
  @IsISO8601()
  end_date?: string;
}
