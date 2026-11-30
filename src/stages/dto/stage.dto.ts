import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsHexColor,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * Corpo do `POST /stages` — coluna **pessoal** do vendedor.
 *
 * A coluna do padrão (`ownerId = null`) é do Administrador e tem rota própria
 * (`/stages/pattern`); o vendedor só cria colunas no próprio board.
 */
export class CreateStageDto {
  @ApiProperty({ example: 'Minhas anotações', maxLength: 60 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(60)
  name: string;

  @ApiPropertyOptional({ example: '#10b981', description: 'Cor em hexadecimal.' })
  @IsOptional()
  @IsHexColor()
  color_hex?: string;

  @ApiPropertyOptional({ example: 6, description: 'Posição no board (ordem crescente).' })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @ApiPropertyOptional({
    example: 'PROPOSTA',
    description:
      'Código da coluna do padrão à qual esta coluna se ancora. Ausente = coluna pessoal sem âncora.',
  })
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() !== '' ? value.trim().toUpperCase() : value,
  )
  @IsOptional()
  @IsString()
  @MaxLength(50)
  canonical_code?: string;
}

/** Corpo do `PATCH /stages/:id` — coluna pessoal do dono. */
export class UpdateStageDto {
  @ApiPropertyOptional({ example: 'Minhas anotações', maxLength: 60 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({ example: '#10b981' })
  @IsOptional()
  @IsHexColor()
  color_hex?: string;

  @ApiPropertyOptional({ example: 6 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @ApiPropertyOptional({
    example: 'PROPOSTA',
    description: 'Âncora na coluna do padrão. String vazia solta a âncora.',
  })
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() !== '' ? value.trim().toUpperCase() : value,
  )
  @IsOptional()
  @IsString()
  @MaxLength(50)
  canonical_code?: string;
}

/**
 * Corpo do `POST /stages/pattern` — coluna **canônica** do padrão (Admin).
 *
 * O `code` é o identificador canônico: é ele que a coluna pessoal guarda em
 * `canonicalCode` e o que o Administrador vê no funil consolidado.
 */
export class CreatePatternStageDto {
  @ApiProperty({ example: 'Negociação', maxLength: 60 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(60)
  name: string;

  @ApiProperty({
    example: 'NEGOCIACAO',
    description: 'Código canônico, único por tenant (letras e números).',
  })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @Matches(/^[A-Z0-9_]{2,50}$/, {
    message: 'code deve ter de 2 a 50 caracteres, só letras, números ou _.',
  })
  code: string;

  @ApiPropertyOptional({ example: '#0284c7' })
  @IsOptional()
  @IsHexColor()
  color_hex?: string;

  @ApiPropertyOptional({ example: 5 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @ApiPropertyOptional({
    example: false,
    description: 'Marca a etapa de perda — mover um card para ela exige o motivo da perda.',
  })
  @IsOptional()
  @Type(() => Boolean)
  is_lost_stage?: boolean;
}

/** Corpo do `PATCH /stages/pattern/:id` — coluna canônica do padrão (Admin). */
export class UpdatePatternStageDto {
  @ApiPropertyOptional({ example: 'Negociação', maxLength: 60 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({ example: '#0284c7' })
  @IsOptional()
  @IsHexColor()
  color_hex?: string;

  @ApiPropertyOptional({ example: 5 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @Type(() => Boolean)
  is_lost_stage?: boolean;
}
