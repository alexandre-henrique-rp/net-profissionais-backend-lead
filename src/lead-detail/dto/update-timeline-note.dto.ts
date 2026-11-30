import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Corpo do `PATCH /leads/:id/timeline-notes/:noteId`.
 *
 * Só o **texto** e o **título** podem mudar: o tipo da interação (NOTA,
 * LIGAÇÃO, REUNIÃO) e o autor são intocáveis — a anotação continua sendo do
 * mesmo autor, mesmo depois de editada (ASM-071).
 */
export class UpdateTimelineNoteDto {
  @ApiPropertyOptional({
    example: 'Cliente pediu para voltar quinta.',
    maxLength: 2000,
    description: 'Texto da anotação.',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'A anotação não pode ficar vazia.' })
  @MaxLength(2000)
  content?: string;

  @ApiPropertyOptional({
    example: 'Nota',
    maxLength: 120,
    description: 'Título da anotação.',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'O título não pode ficar vazio.' })
  @MaxLength(120)
  title?: string;
}
