import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** Corpo do `POST /tasks/pages` — página nova (Administrador). */
export class CreateTaskPageDto {
  @ApiProperty({ example: 'Implantação', maxLength: 80 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @ApiPropertyOptional({
    example: 'Tarefas do projeto de implantação',
    maxLength: 500,
    nullable: true,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({
    example: 0,
    description: 'Posição na lista de páginas (ordem crescente).',
  })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;
}

/** Corpo do `PATCH /tasks/pages/:id` — edição da página (Administrador). */
export class UpdateTaskPageDto {
  @ApiPropertyOptional({ example: 'Implantação 2027', maxLength: 80 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({ example: 1 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;
}

/** Corpo do `POST /tasks/pages/:id/members` — quem entra na página. */
export class AddTaskPageMembersDto {
  @ApiProperty({
    type: [String],
    example: ['33333333-3333-4333-8333-333333333333'],
    description:
      'Pessoas ativas da corporação que já têm acesso ao módulo Tarefas.',
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  user_ids!: string[];
}
