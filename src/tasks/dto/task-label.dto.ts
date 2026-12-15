import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsHexColor,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

/** Corpo do `POST /tasks/pages/:id/labels` — etiqueta nova na página. */
export class CreateTaskLabelDto {
  @ApiProperty({ example: 'Urgente', maxLength: 40 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name!: string;

  @ApiProperty({ example: '#ef4444', description: 'Cor em hexadecimal.' })
  @IsHexColor()
  color_hex!: string;
}

/** Corpo do `PATCH /tasks/labels/:id`. */
export class UpdateTaskLabelDto {
  @ApiPropertyOptional({ example: 'Crítico', maxLength: 40 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name?: string;

  @ApiPropertyOptional({ example: '#f97316' })
  @IsOptional()
  @IsHexColor()
  color_hex?: string;
}

/** Corpo do `POST /tasks/:id/labels` — vincula uma etiqueta da página à tarefa. */
export class LinkTaskLabelDto {
  @ApiProperty({
    example: '77777777-7777-4777-8777-777777777777',
    description: 'Etiqueta da mesma página da tarefa.',
  })
  @IsUUID('4')
  label_id!: string;
}
