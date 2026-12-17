import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Corpo de `POST /finance/invoices/:invoiceId/cancel`. */
export class CancelInvoiceDto {
  @ApiProperty({
    description: 'Motivo do cancelamento da parcela.',
    example: 'NF emitida com valor errado.',
    maxLength: 500,
  })
  @IsString()
  @Transform(({ value }) => trim(value))
  @IsNotEmpty({ message: 'Informe o motivo do cancelamento.' })
  @MaxLength(500)
  reason!: string;
}
