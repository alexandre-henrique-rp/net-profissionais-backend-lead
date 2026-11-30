import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

/** Filtro de `GET /notifications`. */
export class NotificationsQueryDto {
  @ApiPropertyOptional({
    description: 'Traz apenas as notificações ainda não lidas.',
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  unread_only?: boolean;
}

/**
 * Corpo de `POST /leads/:id/tasks` — o alerta (tarefa) do vendedor sobre o
 * lead.
 *
 * A tarefa **não** entra na agenda: ela vira notificação quando o prazo vence.
 */
export class CreateLeadTaskDto {
  @ApiProperty({ example: 'Enviar proposta', maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title!: string;

  @ApiProperty({
    example: '2026-11-27T21:00:00.000Z',
    description: 'Prazo do alerta (ISO 8601 em UTC).',
  })
  @IsISO8601()
  due_at!: string;
}
