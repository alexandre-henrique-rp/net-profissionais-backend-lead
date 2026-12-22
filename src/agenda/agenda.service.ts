import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeEventsService } from '../realtime/realtime-events.service.js';
import type {
  AgendaKindValue,
  AgendaQueryDto,
  AgendaScopeValue,
  CreateAgendaEventDto,
  UpdateAgendaEventDto,
} from './dto/agenda-event.dto.js';

/**
 * Paleta de cores dos colaboradores (ADR-010).
 *
 * A cor nunca repete entre pessoas do mesmo tenant: o backend atribui a
 * primeira cor livre e o Administrador pode trocar por outra ainda não usada.
 */
export const USER_COLOR_PALETTE = [
  '#4f46e5',
  '#2563eb',
  '#0284c7',
  '#059669',
  '#d97706',
  '#eb3a42',
  '#7c3aed',
  '#64748b',
] as const;

export interface AgendaParticipant {
  id: string;
  name: string;
  color_hex: string;
  operational_role: string;
}

/** Seleção completa usada em todas as leituras e escritas do evento. */
const AGENDA_EVENT_INCLUDE = {
  owner: { select: { id: true, name: true, colorHex: true } },
  participants: {
    select: {
      user: {
        select: {
          id: true,
          name: true,
          colorHex: true,
          operationalRole: true,
        },
      },
    },
  },
  _count: {
    select: {
      subtasks: true,
      comments: true,
      attachments: true,
    },
  },
} as const;

/** Projeção enxuta para a listagem da agenda (`GET /agenda`): só o que os cards usam. */
const AGENDA_EVENT_LIST_SELECT = {
  id: true,
  scope: true,
  title: true,
  description: true,
  priority: true,
  kind: true,
  reminderIntervalMinutes: true,
  startsAt: true,
  endsAt: true,
  completedAt: true,
  tenantLeadId: true,
  owner: { select: { id: true, name: true, colorHex: true } },
  participants: {
    select: {
      user: { select: { id: true, name: true } },
    },
  },
  _count: {
    select: {
      subtasks: true,
      comments: true,
      attachments: true,
    },
  },
} as const;

/** Item resumido devolvido por `GET /agenda` (campos completos vão em `/details`). */
export interface AgendaEventSummaryResponse {
  id: string;
  scope: AgendaScopeValue;
  title: string;
  description: string | null;
  priority: 'NORMAL' | 'ATENCAO' | 'URGENTE';
  kind: AgendaKindValue;
  reminder_interval_minutes: number | null;
  starts_at: Date;
  ends_at: Date;
  completed_at: Date | null;
  owner: { id: string; name: string; color_hex: string };
  participants: { id: string; name: string }[];
  subtasks_count: number;
  comments_count: number;
  attachments_count: number;
  tenant_lead_id: string | null;
}

/** Evento da agenda como a tela a exibe. */
export interface AgendaEventResponse {
  id: string;
  scope: AgendaScopeValue;
  title: string;
  description: string | null;
  location: string | null;
  video_url: string | null;
  priority: 'NORMAL' | 'ATENCAO' | 'URGENTE';
  kind: AgendaKindValue;
  reminder_interval_minutes: number | null;
  starts_at: Date;
  ends_at: Date;
  /** Quando foi concluído; `null` enquanto não concluído. */
  completed_at: Date | null;
  /** Dono do evento — a cor do evento é a dele. */
  owner: { id: string; name: string; color_hex: string };
  participants: AgendaParticipant[];
  /** Quantidade de subtarefas do evento. */
  subtasks_count: number;
  /** Quantidade de comentários do evento. */
  comments_count: number;
  /** Quantidade de arquivos anexados ao evento. */
  attachments_count: number;
  /** Lead vinculado (opcional) — o clique no evento abre a ficha. */
  tenant_lead_id: string | null;
}

/** Diretório de pessoas com a cor usada na agenda. */
export type AgendaPerson = AgendaParticipant;

/** Erros de contrato da agenda. */
export const AGENDA_ERROR_CODES = {
  eventNotFound: 'EVENT_NOT_FOUND',
  forbidden: 'FORBIDDEN',
  invalidRange: 'INVALID_RANGE',
  completedLocked: 'EVENT_COMPLETED',
  invalidParticipants: 'INVALID_PARTICIPANTS',
  leadNotFound: 'LEAD_NOT_FOUND',
  userNotFound: 'USER_NOT_FOUND',
} as const;

/**
 * Agenda compartilhada do time (ADR-007).
 *
 * Todos os usuários do tenant **veem** todos os eventos; cada um cria, edita e
 * apaga os próprios, e o Administrador edita qualquer um. A cor do evento é a
 * cor do dono — por isso ela não é duplicada no evento.
 */
@Injectable()
export class AgendaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeEventsService,
  ) {}

  /** `GET /agenda` — eventos do período no escopo pedido (`GENERAL` ou `PERSONAL`). */
  async list(
    user: AuthUser,
    query: AgendaQueryDto,
  ): Promise<AgendaEventSummaryResponse[]> {
    const scope: AgendaScopeValue = query.scope ?? 'GENERAL';
    this.assertCanAccessScope(user, scope);

    const where: Record<string, unknown> = {
      tenantId: user.tenantId,
      deletedAt: null,
      scope,
    };

    if (scope === 'PERSONAL') {
      if (user.operationalRole === 'ADMIN') {
        const targetOwnerId = query.owner_user_id ?? user.userId;

        if (targetOwnerId !== user.userId) {
          const alvo = await this.prisma.user.findFirst({
            where: { id: targetOwnerId, tenantId: user.tenantId },
            select: { id: true },
          });

          if (!alvo) {
            throw new BusinessException(
              404,
              AGENDA_ERROR_CODES.userNotFound,
              'Usuário não encontrado nesta corporação.',
            );
          }
        }

        where.ownerUserId = targetOwnerId;
      } else {
        if (query.owner_user_id && query.owner_user_id !== user.userId) {
          throw new BusinessException(
            403,
            AGENDA_ERROR_CODES.forbidden,
            'Você só pode visualizar a sua própria agenda pessoal.',
          );
        }

        where.ownerUserId = user.userId;
      }
    }

    if (query.from || query.to) {
      where.startsAt = {
        ...(query.from ? { gte: new Date(query.from) } : {}),
        ...(query.to ? { lt: new Date(query.to) } : {}),
      };
    }

    if (query.tenant_lead_id) {
      where.tenantLeadId = query.tenant_lead_id;
    }

    const events = await this.prisma.agendaEvent.findMany({
      where,
      select: AGENDA_EVENT_LIST_SELECT,
      orderBy: { startsAt: 'asc' },
    });

    return events.map(toAgendaEventListResponse);
  }

  /**
   * `GET /agenda/people` — diretório do time com a cor de cada um.
   *
   * É aqui que a cor é atribuída a quem ainda não tem (ADR-010): a primeira
   * livre da paleta, sem repetir entre pessoas do tenant.
   */
  async people(user: AuthUser): Promise<AgendaPerson[]> {
    const pessoas = await this.prisma.user.findMany({
      where: { tenantId: user.tenantId, status: 'ACTIVE' },
      select: { id: true, name: true, colorHex: true, operationalRole: true },
      orderBy: { name: 'asc' },
    });

    const resultado: AgendaPerson[] = [];
    const usadas = new Set(
      pessoas.map((pessoa) => pessoa.colorHex).filter(Boolean) as string[],
    );
    const atualizacoes: Promise<unknown>[] = [];

    for (const pessoa of pessoas) {
      let cor = pessoa.colorHex;

      if (!cor) {
        cor =
          USER_COLOR_PALETTE.find((opcao) => !usadas.has(opcao)) ??
          USER_COLOR_PALETTE[0];
        usadas.add(cor);

        atualizacoes.push(
          this.prisma.user.update({
            where: { id: pessoa.id },
            data: { colorHex: cor },
          }),
        );
      }

      resultado.push({
        id: pessoa.id,
        name: pessoa.name,
        color_hex: cor,
        operational_role: pessoa.operationalRole,
      });
    }

    if (atualizacoes.length > 0) {
      await Promise.all(atualizacoes);
    }

    return resultado;
  }

  /** `POST /agenda` — o evento nasce com o dono sendo quem criou. */
  async create(
    user: AuthUser,
    dto: CreateAgendaEventDto,
  ): Promise<AgendaEventResponse> {
    const scope: AgendaScopeValue = dto.scope ?? 'GENERAL';
    this.assertCanAccessScope(user, scope);

    const inicio = new Date(dto.starts_at);
    const fim = new Date(dto.ends_at);

    this.assertRange(inicio, fim);

    if (dto.tenant_lead_id) {
      await this.assertLeadDoTenant(user.tenantId, dto.tenant_lead_id);
    }

    const cor = await this.ensureColor(user);
    const participantIds =
      scope === 'PERSONAL'
        ? [user.userId]
        : await this.resolveParticipantIds(
            user.tenantId,
            user.userId,
            dto.participant_ids ?? [],
          );

    const evento = await this.prisma.agendaEvent.create({
      data: {
        tenantId: user.tenantId,
        ownerUserId: user.userId,
        scope,
        tenantLeadId: dto.tenant_lead_id ?? null,
        title: dto.title,
        description: dto.description || null,
        location: dto.location ?? null,
        videoUrl: dto.video_url ?? null,
        priority: dto.priority ?? 'NORMAL',
        kind: dto.kind ?? 'EVENTO',
        reminderIntervalMinutes: dto.reminder_interval_minutes ?? null,
        nextReminderAt: dto.reminder_interval_minutes ? inicio : null,
        notifyClient: dto.notify_client ?? true,
        startsAt: inicio,
        endsAt: fim,
        participants: {
          create: participantIds.map((userId) => ({ userId })),
        },
      },
      include: AGENDA_EVENT_INCLUDE,
    });

    const resposta = toAgendaEventResponse(evento);

    this.emitirMudanca(user.tenantId, resposta, scope, user.userId);

    return resposta;
  }

  /** `PATCH /agenda/:id` — só o dono do evento (ou o Admin na agenda geral) edita. */
  async update(
    user: AuthUser,
    id: string,
    dto: UpdateAgendaEventDto,
  ): Promise<AgendaEventResponse> {
    const evento = await this.findEvent(id, user.tenantId);
    const scope: AgendaScopeValue = evento.scope ?? 'GENERAL';
    this.assertCanEditEvent(user, evento);

    const inicio = dto.starts_at ? new Date(dto.starts_at) : evento.startsAt;
    const fim = dto.ends_at ? new Date(dto.ends_at) : evento.endsAt;

    this.assertRange(inicio, fim);

    if (
      evento.completedAt &&
      (inicio.getTime() !== evento.startsAt.getTime() ||
        fim.getTime() !== evento.endsAt.getTime())
    ) {
      throw new BusinessException(
        409,
        AGENDA_ERROR_CODES.completedLocked,
        'Evento concluído não pode ser reagendado. Desfaça a conclusão primeiro.',
      );
    }

    if (dto.tenant_lead_id) {
      await this.assertLeadDoTenant(user.tenantId, dto.tenant_lead_id);
    }

    const participantIds =
      scope === 'PERSONAL'
        ? undefined
        : dto.participant_ids !== undefined
          ? await this.resolveParticipantIds(
              user.tenantId,
              evento.ownerUserId,
              dto.participant_ids,
            )
          : undefined;

    const intervalo =
      dto.reminder_interval_minutes !== undefined
        ? dto.reminder_interval_minutes
        : evento.reminderIntervalMinutes;
    const mudouIntervalo =
      dto.reminder_interval_minutes !== undefined &&
      dto.reminder_interval_minutes !== evento.reminderIntervalMinutes;
    const mudouHorario = inicio.getTime() !== evento.startsAt.getTime();
    let nextReminderAt = evento.nextReminderAt;

    if (intervalo === null || intervalo === undefined) {
      nextReminderAt = null;
    } else if (mudouIntervalo || mudouHorario) {
      nextReminderAt = new Date(Math.max(inicio.getTime(), Date.now()));
    }

    const atualizado = await this.prisma.agendaEvent.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description || null }
          : {}),
        ...(dto.location !== undefined ? { location: dto.location } : {}),
        ...(dto.video_url !== undefined ? { videoUrl: dto.video_url } : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.kind !== undefined ? { kind: dto.kind } : {}),
        ...(dto.reminder_interval_minutes !== undefined
          ? { reminderIntervalMinutes: dto.reminder_interval_minutes }
          : {}),
        ...(mudouIntervalo || mudouHorario || intervalo === null
          ? { nextReminderAt }
          : {}),
        ...(dto.notify_client !== undefined
          ? { notifyClient: dto.notify_client }
          : {}),
        ...(dto.starts_at !== undefined ? { startsAt: inicio } : {}),
        ...(dto.ends_at !== undefined ? { endsAt: fim } : {}),
        ...(dto.tenant_lead_id !== undefined
          ? { tenantLeadId: dto.tenant_lead_id || null }
          : {}),
        ...(participantIds !== undefined
          ? {
              participants: {
                deleteMany: {},
                create: participantIds.map((userId) => ({ userId })),
              },
            }
          : {}),
      },
      include: AGENDA_EVENT_INCLUDE,
    });

    const resposta = toAgendaEventResponse(atualizado);

    this.emitirMudanca(user.tenantId, resposta, scope, evento.ownerUserId);

    return resposta;
  }

  /** `POST /agenda/:id/complete` — marca como concluído (idempotente). */
  async complete(user: AuthUser, id: string): Promise<AgendaEventResponse> {
    const evento = await this.findEvent(id, user.tenantId);
    this.assertCanEditEvent(user, evento);

    return this.gravarConclusao(
      user,
      id,
      evento.completedAt ?? new Date(),
      evento.scope ?? 'GENERAL',
      evento.ownerUserId,
      { nextReminderAt: null },
    );
  }

  /** `POST /agenda/:id/reopen` — desfaz a conclusão. */
  async reopen(user: AuthUser, id: string): Promise<AgendaEventResponse> {
    const evento = await this.findEvent(id, user.tenantId);
    this.assertCanEditEvent(user, evento);

    const proximoDisparo =
      evento.reminderIntervalMinutes != null
        ? new Date(Math.max(evento.startsAt.getTime(), Date.now()))
        : null;

    return this.gravarConclusao(
      user,
      id,
      null,
      evento.scope ?? 'GENERAL',
      evento.ownerUserId,
      { nextReminderAt: proximoDisparo },
    );
  }

  /** `DELETE /agenda/:id` — só o dono do evento (ou o Admin na agenda geral) apaga. */
  async remove(
    user: AuthUser,
    id: string,
  ): Promise<{ deleted: true; id: string }> {
    const evento = await this.findEvent(id, user.tenantId);
    const scope: AgendaScopeValue = evento.scope ?? 'GENERAL';
    this.assertCanEditEvent(user, evento);

    // Exclusão lógica: o evento some da agenda e o "Desfazer" o devolve.
    await this.prisma.agendaEvent.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    this.realtime.emit({
      tenantId: user.tenantId,
      ...(scope === 'PERSONAL' ? { userId: evento.ownerUserId } : {}),
      type: 'agenda.changed',
      payload: { id, deleted: true },
    });

    return { deleted: true, id };
  }

  /** `POST /agenda/:id/restore` — desfaz a exclusão; a mesma permissão. */
  async restore(user: AuthUser, id: string): Promise<AgendaEventResponse> {
    const evento = await this.prisma.agendaEvent.findFirst({
      where: { id, tenantId: user.tenantId, deletedAt: { not: null } },
    });

    if (!evento) {
      throw new BusinessException(
        404,
        AGENDA_ERROR_CODES.eventNotFound,
        'Evento não encontrado nesta corporação.',
      );
    }

    const scope: AgendaScopeValue = evento.scope ?? 'GENERAL';
    this.assertCanEditEvent(user, evento);

    const restaurado = await this.prisma.agendaEvent.update({
      where: { id },
      data: { deletedAt: null },
      include: AGENDA_EVENT_INCLUDE,
    });

    const resposta = toAgendaEventResponse(restaurado);

    this.emitirMudanca(user.tenantId, resposta, scope, evento.ownerUserId);

    return resposta;
  }

  // ------------------------------------------------------------------ interno

  /**
   * Publica a mudança no barramento de tempo real.
   *
   * Eventos pessoais vão direcionados ao dono (ADR-008) sem broadcast geral.
   */
  private emitirMudanca(
    tenantId: string,
    evento: AgendaEventResponse,
    scope: AgendaScopeValue,
    ownerUserId: string,
  ): void {
    this.realtime.emit({
      tenantId,
      ...(scope === 'PERSONAL' ? { userId: ownerUserId } : {}),
      type: 'agenda.changed',
      payload: evento,
    });
  }

  private async gravarConclusao(
    user: AuthUser,
    id: string,
    completedAt: Date | null,
    scope: AgendaScopeValue,
    ownerUserId: string,
    extra: { nextReminderAt: Date | null },
  ): Promise<AgendaEventResponse> {
    const atualizado = await this.prisma.agendaEvent.update({
      where: { id },
      data: { completedAt, ...extra },
      include: AGENDA_EVENT_INCLUDE,
    });

    const resposta = toAgendaEventResponse(atualizado);

    this.emitirMudanca(user.tenantId, resposta, scope, ownerUserId);

    return resposta;
  }

  private async findEvent(id: string, tenantId: string) {
    const evento = await this.prisma.agendaEvent.findFirst({
      where: { id, tenantId, deletedAt: null },
    });

    if (!evento) {
      throw new BusinessException(
        404,
        AGENDA_ERROR_CODES.eventNotFound,
        'Evento não encontrado nesta corporação.',
      );
    }

    return evento;
  }

  /** Financeiro não acessa a agenda geral do time (usa a agenda pessoal). */
  private assertCanAccessScope(user: AuthUser, scope: AgendaScopeValue): void {
    if (scope === 'GENERAL' && user.operationalRole === 'FINANCEIRO') {
      throw new BusinessException(
        403,
        AGENDA_ERROR_CODES.forbidden,
        'O perfil Financeiro não tem acesso à agenda geral. Use a sua agenda pessoal.',
      );
    }
  }

  /**
   * Na agenda pessoal, somente o dono pode editar/excluir (nem o Admin altera
   * a agenda pessoal de outro usuário). Na agenda geral, dono ou Admin.
   */
  private assertCanEditEvent(
    user: AuthUser,
    evento: { ownerUserId: string; scope?: AgendaScopeValue },
  ): void {
    const scope: AgendaScopeValue = evento.scope ?? 'GENERAL';
    this.assertCanAccessScope(user, scope);

    if (scope === 'PERSONAL') {
      if (evento.ownerUserId !== user.userId) {
        throw new BusinessException(
          403,
          AGENDA_ERROR_CODES.forbidden,
          'Você não pode alterar eventos da agenda pessoal de outro usuário.',
        );
      }

      return;
    }

    if (user.operationalRole === 'ADMIN' || evento.ownerUserId === user.userId) {
      return;
    }

    throw new BusinessException(
      403,
      AGENDA_ERROR_CODES.forbidden,
      'Só o dono do evento ou um Administrador pode alterá-lo.',
    );
  }

  private assertRange(inicio: Date, fim: Date): void {
    if (
      Number.isNaN(inicio.getTime()) ||
      Number.isNaN(fim.getTime()) ||
      fim.getTime() <= inicio.getTime()
    ) {
      throw new BusinessException(
        400,
        AGENDA_ERROR_CODES.invalidRange,
        'O fim do evento precisa ser depois do início.',
      );
    }
  }

  private async assertLeadDoTenant(
    tenantId: string,
    leadId: string,
  ): Promise<void> {
    const lead = await this.prisma.tenantLead.findFirst({
      where: { id: leadId, tenantId },
      select: { id: true },
    });

    if (!lead) {
      throw new BusinessException(
        404,
        AGENDA_ERROR_CODES.leadNotFound,
        'Lead não encontrado nesta corporação.',
      );
    }
  }

  /**
   * Resolve os participantes sem confiar no tenant vindo do cliente.
   *
   * A lista escolhida precisa ser inteira de usuários ativos da empresa. Apenas
   * o dono entra automaticamente junto aos participantes escolhidos, sem forçar
   * administradores; o Set elimina duplicatas caso o dono também seja selecionado.
   */
  private async resolveParticipantIds(
    tenantId: string,
    ownerUserId: string,
    selectedIds: string[],
  ): Promise<string[]> {
    const ativos = await this.prisma.user.findMany({
      where: { tenantId, status: 'ACTIVE' },
      select: { id: true },
    });
    const idsAtivos = new Set(ativos.map((pessoa) => pessoa.id));
    const listaObrigatoria = [ownerUserId, ...selectedIds];
    const invalido = listaObrigatoria.find((id) => !idsAtivos.has(id));

    if (invalido) {
      throw new BusinessException(
        400,
        AGENDA_ERROR_CODES.invalidParticipants,
        'Os participantes precisam ser usuários ativos desta corporação.',
      );
    }

    return [...new Set([ownerUserId, ...selectedIds])];
  }

  /** Garante que o usuário tenha cor — a primeira livre da paleta. */
  private async ensureColor(user: AuthUser): Promise<string> {
    const atual = await this.prisma.user.findFirst({
      where: { id: user.userId, tenantId: user.tenantId },
      select: { colorHex: true },
    });

    if (atual?.colorHex) {
      return atual.colorHex;
    }

    const emUso = await this.prisma.user.findMany({
      where: { tenantId: user.tenantId, colorHex: { not: null } },
      select: { colorHex: true },
    });
    const usadas = new Set(emUso.map((linha) => linha.colorHex) as string[]);
    const cor =
      USER_COLOR_PALETTE.find((opcao) => !usadas.has(opcao)) ??
      USER_COLOR_PALETTE[0];

    await this.prisma.user.update({
      where: { id: user.userId },
      data: { colorHex: cor },
    });

    return cor;
  }
}

/** Evento do Prisma → evento como a tela a exibe. */
function toAgendaEventResponse(evento: {
  id: string;
  scope?: AgendaScopeValue;
  title: string;
  description: string | null;
  location: string | null;
  videoUrl: string | null;
  priority: 'NORMAL' | 'ATENCAO' | 'URGENTE';
  kind?: AgendaKindValue;
  reminderIntervalMinutes?: number | null;
  startsAt: Date;
  endsAt: Date;
  completedAt: Date | null;
  tenantLeadId: string | null;
  owner: { id: string; name: string; colorHex: string | null };
  participants: {
    user: {
      id: string;
      name: string;
      colorHex: string | null;
      operationalRole: string;
    };
  }[];
  _count?: {
    subtasks?: number;
    comments?: number;
    attachments?: number;
  };
}): AgendaEventResponse {
  return {
    id: evento.id,
    scope: evento.scope ?? 'GENERAL',
    title: evento.title,
    description: evento.description,
    location: evento.location,
    video_url: evento.videoUrl,
    priority: evento.priority,
    kind: evento.kind ?? 'EVENTO',
    reminder_interval_minutes: evento.reminderIntervalMinutes ?? null,
    starts_at: evento.startsAt,
    ends_at: evento.endsAt,
    completed_at: evento.completedAt,
    owner: {
      id: evento.owner.id,
      name: evento.owner.name,
      color_hex: evento.owner.colorHex ?? '#64748b',
    },
    participants: evento.participants
      .map(({ user }) => ({
        id: user.id,
        name: user.name,
        color_hex: user.colorHex ?? '#64748b',
        operational_role: user.operationalRole,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    subtasks_count: evento._count?.subtasks ?? 0,
    comments_count: evento._count?.comments ?? 0,
    attachments_count: evento._count?.attachments ?? 0,
    tenant_lead_id: evento.tenantLeadId,
  };
}

/** Projeção enxuta da listagem → formato resumido dos cards. */
function toAgendaEventListResponse(evento: {
  id: string;
  scope?: AgendaScopeValue;
  title: string;
  description: string | null;
  priority: 'NORMAL' | 'ATENCAO' | 'URGENTE';
  kind?: AgendaKindValue;
  reminderIntervalMinutes?: number | null;
  startsAt: Date;
  endsAt: Date;
  completedAt: Date | null;
  tenantLeadId: string | null;
  owner: { id: string; name: string; colorHex: string | null };
  participants: { user: { id: string; name: string } }[];
  _count?: {
    subtasks?: number;
    comments?: number;
    attachments?: number;
  };
}): AgendaEventSummaryResponse {
  return {
    id: evento.id,
    scope: evento.scope ?? 'GENERAL',
    title: evento.title,
    description: evento.description,
    priority: evento.priority,
    kind: evento.kind ?? 'EVENTO',
    reminder_interval_minutes: evento.reminderIntervalMinutes ?? null,
    starts_at: evento.startsAt,
    ends_at: evento.endsAt,
    completed_at: evento.completedAt,
    owner: {
      id: evento.owner.id,
      name: evento.owner.name,
      color_hex: evento.owner.colorHex ?? '#64748b',
    },
    participants: evento.participants
      .map(({ user }) => ({ id: user.id, name: user.name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    subtasks_count: evento._count?.subtasks ?? 0,
    comments_count: evento._count?.comments ?? 0,
    attachments_count: evento._count?.attachments ?? 0,
    tenant_lead_id: evento.tenantLeadId,
  };
}
