import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  Max,
  MaxLength,
} from 'class-validator';
import { DATE_ONLY_PATTERN } from '../finance-dates.js';
import { MAX_MONEY } from './save-deal-invoices.dto.js';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Corpo de `POST /finance/invoices/:invoiceId/pay`. */
export class PayInvoiceDto {
  @ApiProperty({
    description: 'Data do pagamento (`AAAA-MM-DD`).',
    example: '2026-11-01',
  })
  @Matches(DATE_ONLY_PATTERN, {
    message: 'A data do pagamento deve estar no formato AAAA-MM-DD.',
  })
  paid_at!: string;

  @ApiProperty({
    description: 'Valor recebido (positivo, até 2 casas).',
    example: 16000,
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(MAX_MONEY)
  paid_amount!: number;

  @ApiPropertyOptional({
    description: 'Observação do pagamento.',
    maxLength: 500,
  })
  @IsOptional()
  @Transform(({ value }) => trim(value))
  @IsString()
  @MaxLength(500)
  notes?: string;
}
