import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { DATE_ONLY_PATTERN } from '../finance-dates.js';

/** Maior valor que cabe em `Decimal(14, 2)`. */
export const MAX_MONEY = 999_999_999_999.99;

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Uma parcela do lote: com `id` edita a parcela em aberto, sem `id` cria. */
export class InvoiceInputDto {
  @ApiPropertyOptional({
    description:
      'Id da parcela em aberto que está sendo editada. Ausente = parcela nova.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ description: 'Número da parcela (1 a 999).', example: 1 })
  @IsInt()
  @Min(1)
  @Max(999)
  installment!: number;

  @ApiProperty({
    description:
      'Número da nota fiscal. Pode repetir entre parcelas do mesmo negócio.',
    example: '1.270',
  })
  @IsString()
  @Transform(({ value }) => trim(value))
  @IsNotEmpty({ message: 'Informe o número da nota fiscal.' })
  @MaxLength(40)
  invoice_number!: string;

  @ApiProperty({
    description: 'Data de emissão (`AAAA-MM-DD`).',
    example: '2026-10-02',
  })
  @Matches(DATE_ONLY_PATTERN, {
    message: 'A emissão deve estar no formato AAAA-MM-DD.',
  })
  issued_at!: string;

  @ApiProperty({
    description: 'Vencimento (`AAAA-MM-DD`), no dia da emissão ou depois.',
    example: '2026-11-02',
  })
  @Matches(DATE_ONLY_PATTERN, {
    message: 'O vencimento deve estar no formato AAAA-MM-DD.',
  })
  due_date!: string;

  @ApiProperty({
    description: 'Valor da parcela (positivo, até 2 casas).',
    example: 16000,
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(MAX_MONEY)
  amount!: number;
}

/** Corpo de `PUT /finance/deals/:tenantLeadId/invoices`. */
export class SaveDealInvoicesDto {
  @ApiProperty({
    description: '`version` do negócio lida com as parcelas (lock otimista).',
    example: 3,
  })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty({
    type: [InvoiceInputDto],
    description:
      'Parcelas em aberto do negócio depois da edição. Em aberto omitida é apagada; pagas e canceladas não mudam.',
  })
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => InvoiceInputDto)
  invoices!: InvoiceInputDto[];

  @ApiPropertyOptional({
    description: 'Observação gravada em cada parcela criada ou editada.',
    maxLength: 500,
  })
  @IsOptional()
  @Transform(({ value }) => trim(value))
  @IsString()
  @MaxLength(500)
  notes?: string;
}
