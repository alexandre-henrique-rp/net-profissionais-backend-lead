import { ApiProperty } from '@nestjs/swagger';
import {
  IsNumber,
  IsPositive,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { DATE_ONLY_PATTERN, MONTH_PATTERN } from '../finance-dates.js';
import { MAX_MONEY } from './save-deal-invoices.dto.js';

const MONTH_MESSAGE = 'O mês deve estar no formato AAAA-MM.';
const RATE_MESSAGE =
  'Use um percentual entre 0 e 100, com até duas casas decimais.';

/** Query `?month=AAAA-MM` das comissões e metas. */
export class MonthQueryDto {
  @ApiProperty({
    description: 'Mês de referência (`AAAA-MM`).',
    example: '2026-10',
  })
  @Matches(MONTH_PATTERN, { message: MONTH_MESSAGE })
  month!: string;
}

/** Corpo de `PUT /finance/commission-settings` (0% = sem comissão). */
export class DefaultRateDto {
  @ApiProperty({
    description: 'Percentual padrão da corporação (0 a 100, até 2 casas).',
    example: 0,
  })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: RATE_MESSAGE })
  @Min(0, { message: RATE_MESSAGE })
  @Max(100, { message: RATE_MESSAGE })
  default_rate!: number;
}

/** Corpo de `PUT /finance/commissions/:userId/rate`; `null` volta ao padrão. */
export class UserRateDto {
  @ApiProperty({
    description:
      'Percentual próprio (0 a 100, até 2 casas). `null` volta ao padrão.',
    example: 2,
    nullable: true,
    type: Number,
  })
  @ValidateIf((dto: UserRateDto) => dto.rate !== null)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: RATE_MESSAGE })
  @Min(0, { message: RATE_MESSAGE })
  @Max(100, { message: RATE_MESSAGE })
  rate!: number | null;
}

/** Corpo de `PUT /finance/goals/team|:userId`; `null` apaga a meta. */
export class GoalAmountDto {
  @ApiProperty({
    description: 'Meta do mês (positiva, até 2 casas). `null` apaga a meta.',
    example: 500000,
    nullable: true,
    type: Number,
  })
  @ValidateIf((dto: GoalAmountDto) => dto.amount !== null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(MAX_MONEY)
  amount!: number | null;
}

/** Corpo de `POST /finance/commissions/:userId/payouts`. */
export class MarkPayoutDto {
  @ApiProperty({
    description: 'Mês da comissão (`AAAA-MM`).',
    example: '2026-10',
  })
  @Matches(MONTH_PATTERN, { message: MONTH_MESSAGE })
  month!: string;

  @ApiProperty({
    description: 'Data do pagamento (`AAAA-MM-DD`).',
    example: '2026-11-05',
  })
  @Matches(DATE_ONLY_PATTERN, {
    message: 'A data do pagamento deve estar no formato AAAA-MM-DD.',
  })
  paid_at!: string;
}
