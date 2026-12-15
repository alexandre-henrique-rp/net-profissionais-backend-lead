import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsHexColor,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** Corpo do `POST /tasks/pages/:id/columns` — coluna nova (membro da página). */
export class CreateTaskColumnDto {
  @ApiProperty({ example: 'Em andamento', maxLength: 60 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @ApiPropertyOptional({
    example: '#4f46e5',
    description: 'Cor em hexadecimal.',
  })
  @IsOptional()
  @IsHexColor()
  color_hex?: string;

  @ApiPropertyOptional({
    example: false,
    description:
      'Coluna de concluído: as tarefas que entram nela ficam marcadas como concluídas.',
  })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  is_done?: boolean;

  @ApiPropertyOptional({
    example: 0,
    description: 'Posição no quadro (ordem crescente). Ausente = fim.',
  })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;
}

/** Corpo do `PATCH /tasks/columns/:id` — edição da coluna (membro da página). */
export class UpdateTaskColumnDto {
  @ApiPropertyOptional({ example: 'Em revisão', maxLength: 60 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({ example: '#10b981' })
  @IsOptional()
  @IsHexColor()
  color_hex?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  is_done?: boolean;

  @ApiPropertyOptional({ example: 2 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;
}
