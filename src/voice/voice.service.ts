import { Injectable, Optional } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  AgendaService,
  type AgendaEventResponse,
} from '../agenda/agenda.service.js';
import type { AuthUser } from '../common/auth/auth.types.js';
import {
  ASSISTANT_SESSION_TTL_SECONDS,
  SessionService,
} from '../common/auth/session.service.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { TaskAccessService } from '../tasks/task-access.service.js';
import { TaskBoardService } from '../tasks/task-board.service.js';
import {
  TaskDetailService,
  type TaskDetail,
} from '../tasks/task-detail.service.js';
import { TaskPagesService } from '../tasks/task-pages.service.js';
import type {
  ExecuteVoiceCommandDto,
  ParseVoiceCommandDto,
} from './dto/voice-command.dto.js';
import {
  parseVoiceCommand,
  type ParsedVoiceCommand,
} from './voice-parser.js';

export type VoiceCommandExecutionResult =
  | {
      intent: 'agenda';
      message: string;
      parsed: ParsedVoiceCommand;
      event: AgendaEventResponse;
    }
  | {
      intent: 'task';
      message: string;
      parsed: ParsedVoiceCommand;
      page_id: string;
      page_name: string;
      task: TaskDetail;
    };

export interface AssistantTokenStatus {
  connected: boolean;
  created_at: string | null;
  expires_at: string | null;
}

export interface GeneratedAssistantToken {
  token: string;
  token_type: 'Bearer';
  created_at: string;
  expires_at: string;
}

interface StoredAssistantMeta {
  sessionId: string;
  createdAt: string;
  expiresAt: string;
}

/**
 * Interpreta e executa comandos por voz vindos de assistentes do celular
 * (Siri / Apple Shortcuts, Google Assistente, Copilot/Cortana) e do PWA.
 */
@Injectable()
export class VoiceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly agenda: AgendaService,
    private readonly taskAccess: TaskAccessService,
    private readonly taskPages: TaskPagesService,
    private readonly taskBoard: TaskBoardService,
    private readonly taskDetail: TaskDetailService,
    @Optional() private readonly sessionService?: SessionService,
    @Optional() private readonly jwtService?: JwtService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  parse(dto: ParseVoiceCommandDto, now?: Date): ParsedVoiceCommand {
    return parseVoiceCommand(dto.transcript, { mode: dto.mode, now });
  }

  async getAssistantTokenStatus(user: AuthUser): Promise<AssistantTokenStatus> {
    const meta = await this.readAssistantMeta(user.userId);
    if (!meta || !this.sessionService) {
      return { connected: false, created_at: null, expires_at: null };
    }

    const active = await this.sessionService.read(meta.sessionId);
    if (!active) {
      await this.redis?.deleteVoiceAssistantMeta(user.userId);
      return { connected: false, created_at: null, expires_at: null };
    }

    return {
      connected: true,
      created_at: meta.createdAt,
      expires_at: meta.expiresAt,
    };
  }

  async generateAssistantToken(
    user: AuthUser,
  ): Promise<GeneratedAssistantToken> {
    if (!this.sessionService || !this.jwtService || !this.redis) {
      throw new BusinessException(
        503,
        'VOICE_TOKEN_UNAVAILABLE',
        'Geração de chave de assistente indisponível neste momento.',
      );
    }

    const previous = await this.readAssistantMeta(user.userId);
    if (previous?.sessionId) {
      await this.sessionService.destroy(previous.sessionId);
    }

    const sessionId = await this.sessionService.create(
      {
        id: user.userId,
        tenantId: user.tenantId,
        role: user.role,
        operationalRole: user.operationalRole,
      },
      ASSISTANT_SESSION_TTL_SECONDS,
    );

    const token = await this.jwtService.signAsync(
      { sessionId, purpose: 'assistant' },
      { secret: env().JWT_SECRET, expiresIn: '365d' },
    );

    const now = Date.now();
    const createdAt = new Date(now).toISOString();
    const expiresAt = new Date(
      now + ASSISTANT_SESSION_TTL_SECONDS * 1000,
    ).toISOString();

    await this.redis.setVoiceAssistantMeta(
      user.userId,
      JSON.stringify({ sessionId, createdAt, expiresAt }),
      ASSISTANT_SESSION_TTL_SECONDS,
    );

    return {
      token,
      token_type: 'Bearer',
      created_at: createdAt,
      expires_at: expiresAt,
    };
  }

  async revokeAssistantToken(user: AuthUser): Promise<{ revoked: true }> {
    const meta = await this.readAssistantMeta(user.userId);
    if (meta?.sessionId && this.sessionService) {
      await this.sessionService.destroy(meta.sessionId);
    }
    await this.redis?.deleteVoiceAssistantMeta(user.userId);
    return { revoked: true };
  }

  private async readAssistantMeta(
    userId: string,
  ): Promise<StoredAssistantMeta | null> {
    if (!this.redis) return null;
    const raw = await this.redis.getVoiceAssistantMeta(userId);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<StoredAssistantMeta>;
      if (
        typeof parsed.sessionId !== 'string' ||
        typeof parsed.createdAt !== 'string' ||
        typeof parsed.expiresAt !== 'string'
      ) {
        return null;
      }
      return {
        sessionId: parsed.sessionId,
        createdAt: parsed.createdAt,
        expiresAt: parsed.expiresAt,
      };
    } catch {
      return null;
    }
  }

  async execute(
    user: AuthUser,
    dto: ExecuteVoiceCommandDto,
    now?: Date,
  ): Promise<VoiceCommandExecutionResult> {
    const spokenText = dto.transcript ?? dto.text ?? dto.comando;

    if (!spokenText && !dto.title) {
      throw new BusinessException(
        400,
        'VOICE_EMPTY_COMMAND',
        'Informe o texto falado ou um título para criar por voz.',
      );
    }

    const baseParsed = parseVoiceCommand(spokenText ?? dto.title ?? '', {
      mode: dto.mode ?? dto.intent ?? 'auto',
      now,
    });

    const intent = dto.intent ?? baseParsed.intent;
    const title = (dto.title ?? baseParsed.title).trim();

    if (!title) {
      throw new BusinessException(
        400,
        'VOICE_EMPTY_TITLE',
        'Não foi possível identificar o título do comando.',
      );
    }

    const parsed: ParsedVoiceCommand = {
      ...baseParsed,
      intent,
      title,
      starts_at: dto.starts_at ?? baseParsed.starts_at,
      ends_at: dto.ends_at ?? baseParsed.ends_at,
      due_at: dto.due_at ?? baseParsed.due_at,
      duration_minutes: dto.duration_minutes ?? baseParsed.duration_minutes,
      agenda_kind: dto.agenda_kind ?? baseParsed.agenda_kind,
      agenda_priority: dto.agenda_priority ?? baseParsed.agenda_priority,
      agenda_scope: dto.agenda_scope ?? baseParsed.agenda_scope,
      task_priority: dto.task_priority ?? baseParsed.task_priority,
    };

    if (intent === 'agenda') {
      return this.executeAgenda(user, dto, parsed);
    }

    return this.executeTask(user, dto, parsed);
  }

  private async executeAgenda(
    user: AuthUser,
    dto: ExecuteVoiceCommandDto,
    parsed: ParsedVoiceCommand,
  ): Promise<VoiceCommandExecutionResult> {
    const startIso = parsed.starts_at ?? new Date().toISOString();
    const startDate = new Date(startIso);
    if (Number.isNaN(startDate.getTime())) {
      throw new BusinessException(
        400,
        'VOICE_INVALID_DATE',
        'Data ou horário inválidos para o agendamento.',
      );
    }

    const parsedEndDate = parsed.ends_at ? new Date(parsed.ends_at) : null;
    const endIso =
      parsedEndDate &&
      !Number.isNaN(parsedEndDate.getTime()) &&
      parsedEndDate > startDate
        ? parsedEndDate.toISOString()
        : new Date(
            startDate.getTime() + (parsed.duration_minutes || 30) * 60_000,
          ).toISOString();

    // O perfil Financeiro não enxerga a agenda geral: força PERSONAL.
    const scope =
      user.operationalRole === 'FINANCEIRO' ? 'PERSONAL' : parsed.agenda_scope;

    const event = await this.agenda.create(user, {
      title: parsed.title.slice(0, 120),
      description: dto.description ?? null,
      kind: parsed.agenda_kind,
      priority: parsed.agenda_priority,
      scope,
      starts_at: startIso,
      ends_at: endIso,
    });

    return {
      intent: 'agenda',
      message: `Agendamento "${event.title}" criado com sucesso.`,
      parsed: { ...parsed, agenda_scope: scope, starts_at: startIso, ends_at: endIso },
      event,
    };
  }

  private async executeTask(
    user: AuthUser,
    dto: ExecuteVoiceCommandDto,
    parsed: ParsedVoiceCommand,
  ): Promise<VoiceCommandExecutionResult> {
    const access = await this.taskAccess.myAccess(user);
    if (!access.has_access) {
      throw new BusinessException(
        403,
        'TASK_ACCESS_DENIED',
        'Você ainda não tem acesso ao módulo Tarefas.',
      );
    }

    const pages = await this.taskPages.list(user);
    const activePages = pages.filter((page) => !page.archived_at);
    const targetPage = dto.page_id
      ? activePages.find((page) => page.id === dto.page_id)
      : activePages[0];

    if (!targetPage) {
      throw new BusinessException(
        400,
        'VOICE_NO_TASK_PAGE',
        'Nenhuma página de tarefas disponível para salvar este comando.',
      );
    }

    let columnId = dto.column_id;
    if (!columnId) {
      const columns = await this.prisma.taskColumn.findMany({
        where: { pageId: targetPage.id, deletedAt: null },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, isDone: true },
      });

      const firstOpen = columns.find((column) => !column.isDone) ?? columns[0];
      if (!firstOpen) {
        throw new BusinessException(
          400,
          'VOICE_NO_TASK_COLUMN',
          'A página de tarefas selecionada não possui colunas.',
        );
      }
      columnId = firstOpen.id;
    }

    const card = await this.taskBoard.createTask(user, targetPage.id, {
      title: parsed.title.slice(0, 200),
      column_id: columnId,
    });

    const patch: {
      description?: string | null;
      priority?: ParsedVoiceCommand['task_priority'];
      due_at?: string | null;
    } = {};

    if (dto.description) patch.description = dto.description;
    if (parsed.task_priority !== 'NORMAL') patch.priority = parsed.task_priority;
    if (parsed.due_at) patch.due_at = parsed.due_at;

    const task =
      Object.keys(patch).length > 0
        ? await this.taskDetail.update(user, card.id, patch)
        : await this.taskDetail.get(user, card.id);

    return {
      intent: 'task',
      message: `Tarefa "${task.title}" criada em "${targetPage.name}".`,
      parsed,
      page_id: targetPage.id,
      page_name: targetPage.name,
      task,
    };
  }
}
