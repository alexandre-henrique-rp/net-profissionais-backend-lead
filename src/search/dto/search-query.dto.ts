import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** Limite padrão de itens por grupo da busca geral. */
export const SEARCH_GROUP_LIMIT = 5;

/** Teto do limite por grupo. */
export const SEARCH_GROUP_LIMIT_MAX = 10;

/** Teto de itens na resposta inteira, somando os três grupos. */
export const SEARCH_TOTAL_LIMIT = 20;

/**
 * Query do `GET /search` (plano §6.1).
 *
 * O mínimo de dois caracteres evita varredura em tabela inteira com um
 * caractere só; o máximo de 120 é o mesmo das outras buscas da API.
 */
export class SearchQueryDto {
  @ApiProperty({
    description: 'Termo procurado (mínimo de 2 caracteres).',
    example: 'solar',
  })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  q!: string;

  @ApiPropertyOptional({
    description: 'Limite de itens por grupo (padrão 5, teto 10).',
    default: SEARCH_GROUP_LIMIT,
    maximum: SEARCH_GROUP_LIMIT_MAX,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(SEARCH_GROUP_LIMIT_MAX)
  limit?: number;
}
