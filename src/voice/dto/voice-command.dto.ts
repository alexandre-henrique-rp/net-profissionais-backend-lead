import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  AGENDA_KINDS,
  AGENDA_PRIORITIES,
  AGENDA_SCOPES,
  type AgendaKindValue,
  type AgendaPriorityValue,
  type AgendaScopeValue,
} from '../../agenda/dto/agenda-event.dto.js';
import {
  TASK_PRIORITIES,
  type TaskPriorityValue,
} from '../../tasks/dto/task-board.dto.js';

export const VOICE_MODES = ['auto', 'task', 'agenda'] as const;
export type VoiceModeValue = (typeof VOICE_MODES)[number];

export const VOICE_INTENTS = ['task', 'agenda'] as const;
export type VoiceIntentValue = (typeof VOICE_INTENTS)[number];

export class ParseVoiceCommandDto {
  @ApiProperty({
    example: 'Agendar reunião com Solar Villa amanhã às 15h',
    maxLength: 500,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  transcript!: string;

  @ApiPropertyOptional({ enum: VOICE_MODES, default: 'auto' })
  @IsOptional()
  @IsIn(VOICE_MODES)
  mode?: VoiceModeValue;
}

export class ExecuteVoiceCommandDto {
  @ApiPropertyOptional({
    example: 'Agendar reunião com Solar Villa amanhã às 15h',
    description:
      'Frase falada (obrigatória quando usado por Siri/Apple Shortcuts ou Google Assistente sem prévia).',
    maxLength: 500,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  transcript?: string;

  @ApiPropertyOptional({
    description: 'Alias opcional de `transcript` para integrações externas.',
    maxLength: 500,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  text?: string;

  @ApiPropertyOptional({
    description: 'Alias em português de `transcript` para assistentes e webhooks.',
    maxLength: 500,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  comando?: string;

  @ApiPropertyOptional({ enum: VOICE_MODES, default: 'auto' })
  @IsOptional()
  @IsIn(VOICE_MODES)
  mode?: VoiceModeValue;

  @ApiPropertyOptional({ enum: VOICE_INTENTS })
  @IsOptional()
  @IsIn(VOICE_INTENTS)
  intent?: VoiceIntentValue;

  @ApiPropertyOptional({ maxLength: 200 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ maxLength: 500, nullable: true })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({ example: '2026-12-30T18:00:00.000Z', nullable: true })
  @IsOptional()
  @IsISO8601()
  starts_at?: string | null;

  @ApiPropertyOptional({ example: '2026-12-30T18:30:00.000Z', nullable: true })
  @IsOptional()
  @IsISO8601()
  ends_at?: string | null;

  @ApiPropertyOptional({ example: '2026-12-30T21:00:00.000Z', nullable: true })
  @IsOptional()
  @IsISO8601()
  due_at?: string | null;

  @ApiPropertyOptional({ minimum: 5, maximum: 720 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(720)
  duration_minutes?: number;

  @ApiPropertyOptional({ enum: AGENDA_KINDS })
  @IsOptional()
  @IsEnum(AGENDA_KINDS)
  agenda_kind?: AgendaKindValue;

  @ApiPropertyOptional({ enum: AGENDA_PRIORITIES })
  @IsOptional()
  @IsEnum(AGENDA_PRIORITIES)
  agenda_priority?: AgendaPriorityValue;

  @ApiPropertyOptional({ enum: AGENDA_SCOPES })
  @IsOptional()
  @IsEnum(AGENDA_SCOPES)
  agenda_scope?: AgendaScopeValue;

  @ApiPropertyOptional({ enum: TASK_PRIORITIES })
  @IsOptional()
  @IsEnum(TASK_PRIORITIES)
  task_priority?: TaskPriorityValue;

  @ApiPropertyOptional({ description: 'Página de tarefas de destino.' })
  @IsOptional()
  @IsUUID('4')
  page_id?: string;

  @ApiPropertyOptional({ description: 'Coluna de destino dentro da página.' })
  @IsOptional()
  @IsUUID('4')
  column_id?: string;
}
