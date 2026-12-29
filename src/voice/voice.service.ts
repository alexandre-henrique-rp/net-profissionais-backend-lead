import { Injectable } from '@nestjs/common';
import {
  AgendaService,
  type AgendaEventResponse,
} from '../agenda/agenda.service.js';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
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

/**
 * Interpreta e executa comandos por voz vindos do PWA (Web Speech API),
 * Siri / Apple Shortcuts ou Google Assistente.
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
  ) {}

  parse(dto: ParseVoiceCommandDto, now?: Date): ParsedVoiceCommand {
    return parseVoiceCommand(dto.transcript, { mode: dto.mode, now });
  }

  async execute(
    user: AuthUser,
    dto: ExecuteVoiceCommandDto,
    now?: Date,
  ): Promise<VoiceCommandExecutionResult> {
    if (!dto.transcript && !dto.title) {
      throw new BusinessException(
        400,
        'VOICE_EMPTY_COMMAND',
        'Informe o texto falado ou um título para criar por voz.',
      );
    }

    const baseParsed = parseVoiceCommand(dto.transcript ?? dto.title ?? '', {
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
    const endIso =
      parsed.ends_at && new Date(parsed.ends_at) > startDate
        ? parsed.ends_at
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
