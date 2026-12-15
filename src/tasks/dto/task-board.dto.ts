import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** Corpo do `POST /tasks/pages/:id/tasks` — criação rápida (só o título). */
export class CreateTaskDto {
  @ApiProperty({ example: 'Enviar proposta', maxLength: 200 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiProperty({
    example: '88888888-8888-4888-8888-888888888888',
    description: 'Coluna da página onde a tarefa entra.',
  })
  @IsUUID('4')
  column_id!: string;
}

/**
 * Corpo do `PATCH /tasks/:id` — mover a tarefa.
 *
 * Os campos do drawer (título, descrição, responsável, vencimento, prioridade)
 * entram na etapa 5.
 */
export class UpdateTaskDto {
  @ApiPropertyOptional({
    example: '99999999-9999-4999-8999-999999999999',
    description: 'Coluna de destino (da mesma página).',
  })
  @IsOptional()
  @IsUUID('4')
  column_id?: string;

  @ApiPropertyOptional({
    example: 0,
    description: 'Posição dentro da coluna de destino. Ausente = fim.',
  })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;
}
