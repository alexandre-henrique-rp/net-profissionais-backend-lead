import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** Prioridades aceitas no corpo — os mesmos valores do enum do banco. */
export const TASK_PRIORITIES = ['BAIXA', 'NORMAL', 'ALTA', 'URGENTE'] as const;
export type TaskPriorityValue = (typeof TASK_PRIORITIES)[number];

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
 * Corpo do `PATCH /tasks/:id`.
 *
 * Mover (coluna e posição) e editar os campos do painel. A conclusão **não**
 * entra aqui: ela acompanha a coluna de concluído (ASM-098).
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

  @ApiPropertyOptional({ example: 'Enviar proposta revisada', maxLength: 200 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({
    example: 'Incluir o cronograma de implantação.',
    maxLength: 2000,
    nullable: true,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({
    example: '33333333-3333-4333-8333-333333333333',
    nullable: true,
    description:
      'Responsável (membro da página). `null` deixa a tarefa sem responsável.',
  })
  @IsOptional()
  @IsUUID('4')
  assignee_id?: string | null;

  @ApiPropertyOptional({
    example: '2026-12-20T12:00:00.000Z',
    nullable: true,
    description: 'Vencimento em ISO 8601. `null` limpa o vencimento.',
  })
  @IsOptional()
  @IsISO8601()
  due_at?: string | null;

  @ApiPropertyOptional({ enum: TASK_PRIORITIES, example: 'ALTA' })
  @IsOptional()
  @IsEnum(TASK_PRIORITIES)
  priority?: TaskPriorityValue;

  @ApiPropertyOptional({
    example: true,
    description:
      'Conclui (`true`) ou reabre (`false`) a tarefa. Quando há coluna de concluído, move a tarefa para o topo dela.',
  })
  @IsOptional()
  @IsBoolean()
  completed?: boolean;
}
