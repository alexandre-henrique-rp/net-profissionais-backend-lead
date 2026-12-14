import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Corpo de `POST /notifications/broadcast` — o comunicado do Administrador
 * para o time.
 *
 * Vira uma notificação no sino **e** um aviso no aparelho de cada pessoa
 * ativa da corporação.
 */
export class BroadcastNotificationDto {
  @ApiProperty({ example: 'Mudança no horário de atendimento', maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title!: string;

  @ApiProperty({
    example: 'A partir de segunda-feira o suporte atende das 9h às 18h.',
    maxLength: 500,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  body!: string;
}
