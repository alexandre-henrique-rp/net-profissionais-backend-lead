import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/** Corpo do `POST /agenda/:id/subtasks`. */
export class CreateAgendaSubtaskDto {
  @ApiProperty({
    example: 'Enviar proposta atualizada por e-mail',
    maxLength: 200,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Informe o título da subtarefa.' })
  @MaxLength(200)
  title!: string;
}

/** Corpo do `PATCH /agenda/:id/subtasks/:subtaskId`. */
export class UpdateAgendaSubtaskDto {
  @ApiPropertyOptional({
    example: 'Validar assinatura do contrato',
    maxLength: 200,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'O título da subtarefa não pode ficar vazio.' })
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  completed?: boolean;
}

/** Corpo do `POST /agenda/:id/comments`. */
export class CreateAgendaCommentDto {
  @ApiProperty({
    example: 'Cliente confirmou presença com a equipe financeira.',
    maxLength: 1000,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Escreva um comentário antes de enviar.' })
  @MaxLength(1000)
  content!: string;
}

/** Corpo do `PATCH /agenda/:id/comments/:commentId`. */
export class UpdateAgendaCommentDto {
  @ApiProperty({
    example: 'Cliente confirmou presença com a equipe comercial.',
    maxLength: 1000,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'O comentário não pode ficar vazio.' })
  @MaxLength(1000)
  content!: string;
}
