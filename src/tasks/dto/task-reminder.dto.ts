import { ApiProperty } from '@nestjs/swagger';
import { IsISO8601 } from 'class-validator';

/** Corpo do `POST /tasks/:id/reminders` — o lembrete é de quem cria. */
export class CreateTaskReminderDto {
  @ApiProperty({
    example: '2026-12-20T13:00:00.000Z',
    description:
      'Instante do aviso (ISO 8601 com fuso). Precisa ser futuro: o passado é recusado.',
  })
  @IsISO8601()
  remind_at!: string;
}
