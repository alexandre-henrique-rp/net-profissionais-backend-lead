import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean } from 'class-validator';

/** Corpo do `PATCH /agenda/:id/notifications` — a **minha** preferência no evento. */
export class UpdateAgendaNotificationDto {
  @ApiProperty({
    example: false,
    description:
      'Receber notificações deste evento (app e e-mail). Mexe só na preferência de quem chama.',
  })
  @Type(() => Boolean)
  @IsBoolean()
  enabled!: boolean;
}
