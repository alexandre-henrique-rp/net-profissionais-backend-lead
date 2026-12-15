import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

/** Corpo do `POST /tasks/:id/subtasks` — subtarefa nova no fim da lista. */
export class CreateTaskSubtaskDto {
  @ApiProperty({ example: 'Revisar valores', maxLength: 200 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;
}

/** Corpo do `PATCH /tasks/:id/subtasks/:subtaskId`. */
export class UpdateTaskSubtaskDto {
  @ApiPropertyOptional({ example: 'Revisar valores e prazos', maxLength: 200 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  completed?: boolean;
}

/**
 * Corpo do `PATCH /tasks/:id/subtasks/reorder`.
 *
 * A lista tem que ser exatamente a das subtarefas atuais: um único pedido por
 * arrasto, atômico, e a recusa protege contra uma lista que ficou desatualizada.
 */
export class ReorderTaskSubtasksDto {
  @ApiProperty({
    type: [String],
    example: ['11111111-1111-4111-8111-111111111111'],
    description: 'Ids das subtarefas na nova ordem.',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  ordered_ids!: string[];
}
