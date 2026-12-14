import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

/** Corpo de `POST /push-admin/send` — o aviso personalizado do Administrador. */
export class SendPushDto {
  @ApiProperty({ description: 'Pessoa que vai receber (UUID).' })
  @IsUUID()
  user_id!: string;

  @ApiProperty({ example: 'Reunião confirmada', maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title!: string;

  @ApiProperty({
    example: 'O cliente confirmou o horário das 14h.',
    maxLength: 500,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  body!: string;

  @ApiPropertyOptional({
    description: 'Caminho interno do app que o aviso abre. Padrão: /notificacoes.',
    example: '/agenda',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^\//, { message: 'O link precisa ser um caminho interno começando com /.' })
  link?: string;
}
