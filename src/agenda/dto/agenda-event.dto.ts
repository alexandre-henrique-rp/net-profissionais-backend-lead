import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

/**
 * Corpo do `POST /agenda` — evento da agenda compartilhada do time.
 *
 * O instante vai em **ISO 8601 com fuso** (`2026-11-28T14:00:00.000Z`): o
 * backend guarda em UTC e o frontend exibe em America/Sao_Paulo (ADR-007).
 */
export class CreateAgendaEventDto {
  @ApiProperty({ example: 'Reunião com Solar Villa', maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title!: string;

  @ApiPropertyOptional({ example: 'Apresentação da proposta comercial' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({ example: 'Escritório — Sala 3' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  location?: string;

  @ApiProperty({ example: '2026-11-28T17:00:00.000Z' })
  @IsISO8601()
  starts_at!: string;

  @ApiProperty({ example: '2026-11-28T18:00:00.000Z' })
  @IsISO8601()
  ends_at!: string;

  @ApiPropertyOptional({
    example: 'tl_881',
    description: 'Lead ao qual o evento se refere (opcional).',
  })
  @IsOptional()
  @IsUUID()
  tenant_lead_id?: string;
}

/** Corpo do `PATCH /agenda/:id`. */
export class UpdateAgendaEventDto {
  @ApiPropertyOptional({ example: 'Reunião com Solar Villa', maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  location?: string;

  @ApiPropertyOptional({ example: '2026-11-28T17:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  starts_at?: string;

  @ApiPropertyOptional({ example: '2026-11-28T18:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  ends_at?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  tenant_lead_id?: string;
}

/** Filtros de `GET /agenda`. */
export class AgendaQueryDto {
  @ApiPropertyOptional({ example: '2026-11-24T00:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-29T00:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({
    example: 'tl_881',
    description: 'Filtra os eventos de um lead (gaveta do lead).',
  })
  @IsOptional()
  @IsUUID()
  tenant_lead_id?: string;
}
