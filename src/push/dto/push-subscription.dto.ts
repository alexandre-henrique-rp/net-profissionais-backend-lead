import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

/** Plataformas aceitas — é só rótulo de tela. */
export const PUSH_PLATFORMS = ['android', 'ios', 'desktop', 'unknown'] as const;

/** Chaves de criptografia que o navegador entrega junto do endpoint. */
export class PushSubscriptionKeysDto {
  @ApiProperty({ description: 'Chave pública do aparelho (base64 URL-safe).' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  p256dh!: string;

  @ApiProperty({ description: 'Segredo de autenticação do aparelho.' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  auth!: string;
}

/**
 * Corpo de `POST /push/subscriptions` — o que o navegador devolve em
 * `pushManager.subscribe()`.
 */
export class CreatePushSubscriptionDto {
  @ApiProperty({
    description: 'URL do serviço de push (FCM no Android, APNs no iOS).',
    example: 'https://fcm.googleapis.com/fcm/send/abc123',
  })
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  endpoint!: string;

  @ApiProperty({ type: PushSubscriptionKeysDto })
  @ValidateNested()
  @Type(() => PushSubscriptionKeysDto)
  keys!: PushSubscriptionKeysDto;

  @ApiPropertyOptional({
    enum: PUSH_PLATFORMS,
    description:
      'Plataforma detectada no aparelho. Quando não vem, o servidor deduz do User-Agent.',
  })
  @IsOptional()
  @IsIn([...PUSH_PLATFORMS])
  platform?: string;
}
