import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

/**
 * Corpo do `POST /agenda` — evento da agenda compartilhada do time.
 *
 * O instante vai em **ISO 8601 com fuso** (`2026-11-28T14:00:00.000Z`): o
 * backend guarda em UTC e o frontend exibe em America/Sao_Paulo (ADR-007).
 */
export const AGENDA_PRIORITIES = ['NORMAL', 'ATENCAO', 'URGENTE'] as const;
export type AgendaPriorityValue = (typeof AGENDA_PRIORITIES)[number];

export const AGENDA_SCOPES = ['GENERAL', 'PERSONAL'] as const;
export type AgendaScopeValue = (typeof AGENDA_SCOPES)[number];

/** Tipos do agendamento: cada um tem um ícone no card (não mexe na prioridade). */
export const AGENDA_KINDS = ['EVENTO', 'CONTATO', 'SUPORTE', 'LEMBRETE'] as const;
export type AgendaKindValue = (typeof AGENDA_KINDS)[number];

/** Intervalos aceitos do lembrete repetitivo até concluir (minutos). */
export const AGENDA_REMINDER_INTERVALS = [5, 10, 15, 30] as const;

export class CreateAgendaEventDto {
  @ApiProperty({ example: 'Reunião com Solar Villa', maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title!: string;

  @ApiPropertyOptional({
    example: 'Apresentação da proposta comercial',
    maxLength: 500,
    nullable: true,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({ example: 'Escritório — Sala 3', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  location?: string | null;

  @ApiPropertyOptional({
    example: 'https://meet.google.com/abc-defg-hij',
    nullable: true,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(500)
  video_url?: string | null;

  @ApiPropertyOptional({ enum: AGENDA_PRIORITIES, example: 'NORMAL' })
  @IsOptional()
  @IsEnum(AGENDA_PRIORITIES)
  priority?: AgendaPriorityValue;

  @ApiPropertyOptional({
    enum: AGENDA_KINDS,
    example: 'EVENTO',
    description: 'Tipo do agendamento (ícone do card). Ausente = EVENTO.',
  })
  @IsOptional()
  @IsEnum(AGENDA_KINDS)
  kind?: AgendaKindValue;

  @ApiPropertyOptional({
    enum: AGENDA_REMINDER_INTERVALS,
    nullable: true,
    example: 10,
    description:
      'Lembrete repetitivo até concluir: intervalo em minutos (5/10/15/30). Ausente ou null = desligado.',
  })
  @IsOptional()
  @IsIn(AGENDA_REMINDER_INTERVALS)
  reminder_interval_minutes?: number | null;

  @ApiPropertyOptional({
    enum: AGENDA_SCOPES,
    example: 'GENERAL',
    description: 'GENERAL = Agenda do Time; PERSONAL = Agenda Pessoal do dono.',
  })
  @IsOptional()
  @IsEnum(AGENDA_SCOPES)
  scope?: AgendaScopeValue;

  @ApiProperty({ example: '2026-11-28T17:00:00.000Z' })
  @IsISO8601()
  starts_at!: string;

  @ApiProperty({ example: '2026-11-28T18:00:00.000Z' })
  @IsISO8601()
  ends_at!: string;

  @ApiPropertyOptional({
    example: 'tl_881',
    description: 'Lead ao qual o evento se refere (opcional).',
  })
  @IsOptional()
  @IsUUID()
  tenant_lead_id?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['22222222-2222-4222-8222-222222222222'],
    description:
      'Usuários ativos da empresa. O dono e todos os admins ativos entram automaticamente.',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  participant_ids?: string[];

  @ApiPropertyOptional({
    example: true,
    description:
      'O cliente do lead recebe o lembrete por e-mail? Ausente = ligado. Só o dono ou um Administrador decide.',
  })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  notify_client?: boolean;
}

/** Corpo do `PATCH /agenda/:id`. */
export class UpdateAgendaEventDto {
  @ApiPropertyOptional({ example: 'Reunião com Solar Villa', maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  location?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(500)
  video_url?: string | null;

  @ApiPropertyOptional({ enum: AGENDA_PRIORITIES, example: 'NORMAL' })
  @IsOptional()
  @IsEnum(AGENDA_PRIORITIES)
  priority?: AgendaPriorityValue;

  @ApiPropertyOptional({
    enum: AGENDA_KINDS,
    example: 'EVENTO',
    description: 'Tipo do agendamento (ícone do card).',
  })
  @IsOptional()
  @IsEnum(AGENDA_KINDS)
  kind?: AgendaKindValue;

  @ApiPropertyOptional({
    enum: AGENDA_REMINDER_INTERVALS,
    nullable: true,
    example: 10,
    description:
      'Lembrete repetitivo até concluir: intervalo em minutos (5/10/15/30); null desliga.',
  })
  @IsOptional()
  @IsIn(AGENDA_REMINDER_INTERVALS)
  reminder_interval_minutes?: number | null;

  @ApiPropertyOptional({
    enum: AGENDA_SCOPES,
    example: 'GENERAL',
    description: 'GENERAL = Agenda do Time; PERSONAL = Agenda Pessoal do dono.',
  })
  @IsOptional()
  @IsEnum(AGENDA_SCOPES)
  scope?: AgendaScopeValue;

  @ApiPropertyOptional({ example: '2026-11-28T17:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  starts_at?: string;

  @ApiPropertyOptional({ example: '2026-11-28T18:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  ends_at?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  tenant_lead_id?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  participant_ids?: string[];

  @ApiPropertyOptional({
    example: false,
    description:
      'Liga ou desliga o aviso ao cliente do lead (dono ou Administrador).',
  })
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  notify_client?: boolean;
}

/** Filtros de `GET /agenda`. */
export class AgendaQueryDto {
  @ApiPropertyOptional({ example: '2026-11-24T00:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-29T00:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({
    example: 'tl_881',
    description: 'Filtra os eventos de um lead (gaveta do lead).',
  })
  @IsOptional()
  @IsUUID()
  tenant_lead_id?: string;

  @ApiPropertyOptional({
    enum: AGENDA_SCOPES,
    example: 'GENERAL',
    description:
      'Escopo da listagem: GENERAL (Agenda do Time) ou PERSONAL (Agenda Pessoal).',
  })
  @IsOptional()
  @IsEnum(AGENDA_SCOPES)
  scope?: AgendaScopeValue;

  @ApiPropertyOptional({
    example: '22222222-2222-4222-8222-222222222222',
    description:
      'Uso exclusivo do Administrador em `scope=PERSONAL` para visualizar a agenda pessoal de outro usuário.',
  })
  @IsOptional()
  @IsUUID()
  owner_user_id?: string;
}
