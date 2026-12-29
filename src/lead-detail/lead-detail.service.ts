import { Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import {
  LeadTimelineNoteType,
  Prisma,
  TenantLeadStatus,
} from '../generated/prisma/client.js';
import { isWonDeal } from '../finance/won-stage.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateTimelineNoteDto } from './dto/create-timeline-note.dto.js';
import type {
  UpdateLeadCompanyDto,
  UpdateLeadContactDto,
  UpdateLeadDto,
  UpdateLeadSpecialDateDto,
} from './dto/update-lead.dto.js';
import type { UnlinkLeadDto } from './dto/unlink-lead.dto.js';
import type { UpdateTimelineNoteDto } from './dto/update-timeline-note.dto.js';
import {
  LEAD_DETAIL_ERROR_CODES,
  TIMELINE_NOTE_DEFAULT_TITLES,
  UUID_PATTERN,
} from './lead-detail.constants.js';
import { buildUserAvatarUrl } from '../common/avatar.js';
import {
  leadDetailInclude,
  toLeadDetailResponse,
  toTimelineNoteResponse,
  type LeadDetailAgendaEvent,
  type LeadDetailLinkedTask,
  type LeadDetailResponse,
  type LeadDetailRow,
  type LeadDetailStageProgress,
  type TimelineNoteResponse,
} from './lead-detail.mapper.js';

/** Texto padrão da nota quando o vendedor devolve o lead sem justificar. */
const DEFAULT_UNLINK_REASON =
  'Vendedor se desvinculou do lead. Devolvido ao Pool para redistribuição.';

/**
 * Ficha completa do lead — gaveta lateral `Drawer 01` (`TASK-S05-01` a
 * `TASK-S05-03`).
 *
 * `:id` é sempre o `TenantLead` (a oportunidade dentro da corporação), nunca o
 * `Lead` global: o mesmo cliente pode estar em duas carteiras e cada uma tem
 * seu próprio histórico. Toda consulta parte do `tenantId` da sessão — é isso
 * que faz lead de outro tenant responder 404 em vez de vazar dado.
 */
@Injectable()
export class LeadDetailService {
  private readonly logger = new Logger(LeadDetailService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** `GET /leads/:id` — a ficha completa, progresso do vendedor, agenda e tarefas vinculadas. */
  async getDetail(
    tenantLeadId: string,
    user: AuthUser,
  ): Promise<LeadDetailResponse> {
    const row = await this.findDetail(tenantLeadId, user.tenantId);
    this.assertCanRead(user, row);

    const base = toLeadDetailResponse(row);
    const [stagesProgress, agendaEvents, linkedTasks] = await Promise.all([
      this.loadStagesProgress(user.tenantId, row),
      this.loadLinkedAgendaEvents(user, tenantLeadId),
      this.loadLinkedTasks(user.tenantId, tenantLeadId),
    ]);

    return {
      ...base,
      stages_progress: stagesProgress,
      agenda_events: agendaEvents,
      linked_tasks: linkedTasks,
    };
  }

  /** Etapas ordenadas do funil do vendedor (ou canônicas) marcando etapa atual e concluídas. */
  private async loadStagesProgress(
    tenantId: string,
    row: LeadDetailRow,
  ): Promise<LeadDetailStageProgress[]> {
    if (!this.prisma.stage?.findMany) return [];

    let etapas = row.assignedUserId
      ? await this.prisma.stage.findMany({
          where: { tenantId, ownerId: row.assignedUserId },
          orderBy: { position: 'asc' },
          select: {
            id: true,
            name: true,
            code: true,
            position: true,
            colorHex: true,
            isLostStage: true,
            canonicalCode: true,
          },
        })
      : [];

    if (etapas.length === 0) {
      etapas = await this.prisma.stage.findMany({
        where: { tenantId, ownerId: null },
        orderBy: { position: 'asc' },
        select: {
          id: true,
          name: true,
          code: true,
          position: true,
          colorHex: true,
          isLostStage: true,
          canonicalCode: true,
        },
      });
    }

    const currentIndex = etapas.findIndex(
      (etapa) =>
        etapa.id === row.stage.id ||
        (row.stage.canonicalCode &&
          (etapa.code === row.stage.canonicalCode ||
            etapa.canonicalCode === row.stage.canonicalCode)),
    );

    return etapas.map((etapa, index) => ({
      id: etapa.id,
      name: etapa.name,
      code: etapa.code,
      position: etapa.position,
      color_hex: etapa.colorHex,
      is_lost_stage: etapa.isLostStage,
      is_current: index === currentIndex,
      is_completed:
        currentIndex >= 0 && index < currentIndex && !row.stage.isLostStage,
    }));
  }

  /** Agendamentos vinculados ao lead (agenda geral + pessoais do próprio usuário). */
  private async loadLinkedAgendaEvents(
    user: AuthUser,
    tenantLeadId: string,
  ): Promise<LeadDetailAgendaEvent[]> {
    if (!this.prisma.agendaEvent?.findMany) return [];

    const eventos = await this.prisma.agendaEvent.findMany({
      where: {
        tenantId: user.tenantId,
        tenantLeadId,
        deletedAt: null,
        OR: [{ scope: 'GENERAL' }, { ownerUserId: user.userId }],
      },
      orderBy: { startsAt: 'desc' },
      take: 20,
      select: {
        id: true,
        title: true,
        startsAt: true,
        endsAt: true,
        completedAt: true,
        kind: true,
        owner: { select: { id: true, name: true, avatarUpdatedAt: true } },
      },
    });

    return eventos.map((evento) => ({
      id: evento.id,
      title: evento.title,
      starts_at: evento.startsAt,
      ends_at: evento.endsAt,
      completed_at: evento.completedAt,
      kind: evento.kind,
      owner: {
        id: evento.owner.id,
        name: evento.owner.name,
        avatar_url: buildUserAvatarUrl(
          evento.owner.id,
          evento.owner.avatarUpdatedAt,
        ),
      },
    }));
  }

  /** Tarefas do módulo Tarefas vinculadas ao lead. */
  private async loadLinkedTasks(
    tenantId: string,
    tenantLeadId: string,
  ): Promise<LeadDetailLinkedTask[]> {
    if (!this.prisma.task?.findMany) return [];

    const tarefas = await this.prisma.task.findMany({
      where: {
        tenantId,
        tenantLeadId,
        deletedAt: null,
        page: { deletedAt: null },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        pageId: true,
        title: true,
        completedAt: true,
        dueAt: true,
        priority: true,
        column: { select: { name: true } },
        assignee: { select: { id: true, name: true, avatarUpdatedAt: true } },
      },
    });

    return tarefas.map((tarefa) => ({
      id: tarefa.id,
      page_id: tarefa.pageId,
      title: tarefa.title,
      column_name: tarefa.column.name,
      completed_at: tarefa.completedAt,
      due_at: tarefa.dueAt,
      priority: tarefa.priority,
      assignee: tarefa.assignee
        ? {
            id: tarefa.assignee.id,
            name: tarefa.assignee.name,
            avatar_url: buildUserAvatarUrl(
              tarefa.assignee.id,
              tarefa.assignee.avatarUpdatedAt,
            ),
          }
        : null,
    }));
  }

  /**
   * `POST /leads/:id/timeline-notes` — registra a interação.
   *
   * A nota e o `lastContactAt` andam juntos na mesma transação: é esse campo
   * que apaga o alerta de "parado há mais de 48h" no Kanban — nota gravada sem
   * ele deixaria o card em alerta mesmo depois do contato.
   *
   * `version` sobe junto: a nota muda o estado do card, então qualquer escrita
   * otimista que estava em voo (com a versão anterior) precisa ser recusada.
   */
  async createTimelineNote(
    tenantLeadId: string,
    user: AuthUser,
    dto: CreateTimelineNoteDto,
  ): Promise<TimelineNoteResponse> {
    const row = await this.findDetail(tenantLeadId, user.tenantId);
    this.assertCanRead(user, row);

    const title = dto.title?.trim() ?? '';
    const content = dto.content?.trim() ?? '';

    // Nota sem título e sem conteúdo seria uma linha vazia na timeline: o
    // título padrão não salva um registro que não diz nada.
    if (!title && !content) {
      throw new BusinessException(
        400,
        'VALIDATION_ERROR',
        'Informe ao menos `title` ou `content` para registrar a interação.',
      );
    }

    const now = new Date();
    // `contacted_at` permite registrar uma conversa que aconteceu antes do
    // clique; sem ele, o contato é o próprio momento do registro.
    const contactedAt = dto.contacted_at ? new Date(dto.contacted_at) : now;

    // O nome do autor é congelado na escrita: se o colaborador for excluído, a
    // conversa continua attributada a ele (ADR-004).
    const autor = await this.prisma.user.findFirst({
      where: { id: user.userId, tenantId: user.tenantId },
      select: { name: true },
    });

    const note = await this.prisma.$transaction(async (tx) => {
      const created = await tx.leadTimelineNote.create({
        data: {
          tenantLeadId,
          userId: user.userId,
          authorName: autor?.name ?? null,
          type: dto.type,
          title: title || TIMELINE_NOTE_DEFAULT_TITLES[dto.type],
          content: content.length > 0 ? content : null,
        },
        include: { user: { select: { id: true, name: true } } },
      });

      await tx.tenantLead.update({
        where: { id: tenantLeadId, tenantId: user.tenantId },
        data: { lastContactAt: contactedAt, version: { increment: 1 } },
      });

      return created;
    });

    return toTimelineNoteResponse(note);
  }

  /**
   * `PATCH /leads/:id/timeline-notes/:noteId` — corrige o texto de uma nota.
   *
   * Regras (AC-274 a AC-277):
   * - **Só o autor** edita a própria nota; o **Administrador** edita qualquer
   *   uma. Qualquer outro recebe 403 e o texto original fica como está.
   * - A edição **não** mexe em `lastContactAt`: só *criar* nota conta como
   *   contato — corrigir o texto de uma anotação antiga não pode "renovar" o
   *   alerta de lead parado.
   * - A edição **não** vira entrada nova na linha do tempo (Q-041): a anotação
   *   passa a exibir "editado em DD/MM".
   */
  async updateTimelineNote(
    tenantLeadId: string,
    noteId: string,
    user: AuthUser,
    dto: UpdateTimelineNoteDto,
  ): Promise<TimelineNoteResponse> {
    const row = await this.findDetail(tenantLeadId, user.tenantId);
    this.assertCanRead(user, row);

    // Id que nem é UUID não pode existir: responde 404 em vez de deixar o
    // Prisma estourar a conversão e virar 500.
    if (!UUID_PATTERN.test(noteId)) {
      throw new BusinessException(
        404,
        LEAD_DETAIL_ERROR_CODES.timelineNoteNotFound,
        'Anotação não encontrada nesta ficha.',
      );
    }

    const note = await this.prisma.leadTimelineNote.findFirst({
      where: {
        id: noteId,
        tenantLeadId,
        tenantLead: { tenantId: user.tenantId },
      },
      include: { user: { select: { id: true, name: true } } },
    });

    if (!note) {
      throw new BusinessException(
        404,
        LEAD_DETAIL_ERROR_CODES.timelineNoteNotFound,
        'Anotação não encontrada nesta ficha.',
      );
    }

    const podeEditar =
      user.operationalRole === 'ADMIN' || note.userId === user.userId;

    if (!podeEditar) {
      throw new BusinessException(
        403,
        LEAD_DETAIL_ERROR_CODES.forbidden,
        'Só o autor da anotação ou um Administrador pode editá-la.',
      );
    }

    const content = dto.content?.trim();
    const title = dto.title?.trim();

    if (!content && !title) {
      throw new BusinessException(
        400,
        'VALIDATION_ERROR',
        'Informe ao menos `content` ou `title` para editar a anotação.',
      );
    }

    const atualizada = await this.prisma.leadTimelineNote.update({
      where: { id: noteId },
      data: {
        ...(content !== undefined ? { content } : {}),
        ...(title !== undefined ? { title } : {}),
        // A marca de edição: o `updatedAt` é o que a gaveta mostra como
        // "editado em DD/MM".
        updatedAt: new Date(),
      },
      include: { user: { select: { id: true, name: true } } },
    });

    this.logger.log(
      `Anotação ${noteId} editada por ${user.userId} (lead ${tenantLeadId})`,
    );

    return toTimelineNoteResponse(atualizada);
  }

  /**
   * `PATCH /leads/:id` — o vendedor corrige os dados do próprio lead.
   *
   * A edição atravessa as duas camadas do dado: os campos fiscais e de endereço
   * são do `Lead` **global** (o mesmo cliente pode estar em duas corporações —
   * ADR-003), enquanto contatos e datas especiais são do **tenant** (dado
   * pessoal, escopo LGPD).
   *
   * Duas travas de escrita:
   * - **version**: a ficha mudou em outra aba → 409, e o vendedor recarrega.
   * - **responsável**: só o dono do card (ou o Admin) edita; lead sem dono está
   *   no Pool e ninguém edita por ele.
   *
   * A alteração **não vira nota na linha do tempo** (a timeline é do tenant e
   * guarda a conversa comercial): fica registrada como evento de sistema no log
   * de auditoria, com quem editou e o que mudou (ADR-010 / ASM-061).
   */
  async updateLead(
    tenantLeadId: string,
    user: AuthUser,
    dto: UpdateLeadDto,
  ): Promise<LeadDetailResponse> {
    const row = await this.findDetail(tenantLeadId, user.tenantId);
    this.assertCanEdit(user, row.assignedUserId);

    if (dto.version !== row.version) {
      throw new BusinessException(
        409,
        'VERSION_CONFLICT',
        'A ficha deste lead mudou em outra aba. Recarregue para ver a versão mais recente.',
      );
    }

    const camposAlterados = this.camposDaEmpresaAlterados(dto.lead);

    await this.prisma.$transaction(async (tx) => {
      if (dto.lead) {
        await tx.lead.update({
          where: { id: row.leadId },
          data: this.dadosDaEmpresa(dto.lead),
        });
      }

      if (dto.contacts) {
        for (const contato of dto.contacts) {
          if (contato.id) {
            await tx.leadContact.updateMany({
              where: {
                id: contato.id,
                tenantId: user.tenantId,
                leadId: row.leadId,
              },
              data: this.dadosDoContato(contato),
            });
            continue;
          }

          await tx.leadContact.create({
            data: {
              tenantId: user.tenantId,
              leadId: row.leadId,
              ...this.dadosDoContato(contato),
            },
          });
        }
      }

      if (dto.special_dates) {
        for (const data of dto.special_dates) {
          if (data.id) {
            await tx.leadSpecialDate.updateMany({
              where: {
                id: data.id,
                tenantId: user.tenantId,
                leadId: row.leadId,
              },
              data: this.dadosDaDataEspecial(data),
            });
            continue;
          }

          await tx.leadSpecialDate.create({
            data: {
              tenantId: user.tenantId,
              leadId: row.leadId,
              ...this.dadosDaDataEspecial(data),
            },
          });
        }
      }

      await tx.tenantLead.update({
        where: { id: tenantLeadId, tenantId: user.tenantId },
        data: { version: { increment: 1 } },
      });
    });

    // Evento de sistema: quem editou e o que mudou (não é nota da timeline).
    if (camposAlterados.length > 0) {
      this.logger.log(
        `Lead editado: tenantLead=${tenantLeadId} lead=${row.leadId} por ${user.userId} (${user.operationalRole}) campos=${camposAlterados.join(',')}`,
      );
    }

    const updated = await this.findDetail(tenantLeadId, user.tenantId);

    return toLeadDetailResponse(updated);
  }

  /** Só o responsável pelo card (ou o Admin) edita a ficha. */
  private assertCanEdit(user: AuthUser, assignedUserId: string | null): void {
    if (user.operationalRole === 'ADMIN' || assignedUserId === user.userId) {
      return;
    }

    throw new BusinessException(
      403,
      LEAD_DETAIL_ERROR_CODES.forbidden,
      'Só o responsável pelo lead ou um Administrador pode editar esta ficha.',
    );
  }

  /** Nomes dos campos de empresa efetivamente alterados — alimenta o log. */
  private camposDaEmpresaAlterados(lead?: UpdateLeadCompanyDto): string[] {
    if (!lead) {
      return [];
    }

    return Object.keys(lead).filter(
      (campo) => lead[campo as keyof UpdateLeadCompanyDto] !== undefined,
    );
  }

  /** Traduz o DTO da empresa para os campos do `Lead` (snake_case → camelCase). */
  private dadosDaEmpresa(lead: UpdateLeadCompanyDto): Prisma.LeadUpdateInput {
    const dados: Prisma.LeadUpdateInput = {};

    if (lead.company_name !== undefined) dados.companyName = lead.company_name;
    if (lead.trade_name !== undefined) dados.tradeName = lead.trade_name;
    if (lead.primary_cnae !== undefined) dados.primaryCnae = lead.primary_cnae;
    if (lead.postal_code !== undefined) dados.postalCode = lead.postal_code;
    if (lead.street !== undefined) dados.street = lead.street;
    if (lead.number !== undefined) dados.number = lead.number;
    if (lead.complement !== undefined) dados.complement = lead.complement;
    if (lead.neighborhood !== undefined) dados.neighborhood = lead.neighborhood;
    if (lead.city !== undefined) dados.city = lead.city;
    if (lead.state !== undefined) dados.state = lead.state;
    if (lead.company_size !== undefined) dados.companySize = lead.company_size;
    if (lead.capital_social !== undefined) {
      dados.capitalSocial = new Prisma.Decimal(lead.capital_social);
    }
    if (lead.temperature !== undefined) dados.temperature = lead.temperature;

    return dados;
  }

  private dadosDoContato(
    contato: UpdateLeadContactDto,
  ): Omit<
    Prisma.LeadContactUncheckedCreateWithoutLeadInput,
    'tenantId' | 'leadId'
  > {
    return {
      name: contato.name,
      role: contato.role ?? null,
      phone: contato.phone ?? null,
      email: contato.email ?? null,
      isPrimary: contato.is_primary ?? false,
      isDecisionMaker: contato.is_decision_maker ?? false,
    };
  }

  private dadosDaDataEspecial(
    data: UpdateLeadSpecialDateDto,
  ): Omit<
    Prisma.LeadSpecialDateUncheckedCreateWithoutLeadInput,
    'tenantId' | 'leadId'
  > {
    return {
      dateType: data.date_type,
      dayMonth: data.day_month,
      description: data.description ?? null,
    };
  }

  /**
   * `POST /leads/:id/unlink` — desvincula e devolve ao Pool.
   *
   * Só faz sentido devolver oportunidade **em negociação** (`CLAIMED`) ou
   * perdida (`LOST`). Lead `AVAILABLE`/`RETURNED_TO_POOL` já está no Pool:
   * "devolver" de novo é erro de estado (409), não operação idempotente.
   *
   * O card volta para a **primeira etapa** do funil junto com a devolução: um
   * lead perdido devolvido ao Pool mantendo a etapa `7_perdido` seria captado
   * dentro da coluna de perda e sumiria do breakdown de perdas.
   *
   * `claimedAt` é preservado de propósito: a devolução não apaga o registro de
   * que o lead foi captado (é a base histórica da cota diária).
   */
  async unlink(
    tenantLeadId: string,
    user: AuthUser,
    dto: UnlinkLeadDto,
  ): Promise<LeadDetailResponse> {
    const row = await this.findDetail(tenantLeadId, user.tenantId);
    this.assertCanUnlink(user, row.assignedUserId);

    if (
      row.status !== TenantLeadStatus.CLAIMED &&
      row.status !== TenantLeadStatus.LOST
    ) {
      throw new BusinessException(
        409,
        'CONFLICT',
        'Este lead não está em negociação nem perdido: ele já está no Pool e não pode ser devolvido de novo.',
      );
    }

    const reason = dto.reason?.trim();

    await this.prisma.$transaction(async (tx) => {
      const firstStage = await tx.stage.findFirst({
        where: { tenantId: user.tenantId },
        orderBy: { position: 'asc' },
        select: { id: true },
      });

      if (!firstStage) {
        throw new BusinessException(
          422,
          'STAGE_NOT_CONFIGURED',
          'A corporação ainda não possui etapas configuradas no funil.',
        );
      }

      await tx.tenantLead.update({
        where: { id: tenantLeadId, tenantId: user.tenantId },
        data: {
          status: TenantLeadStatus.RETURNED_TO_POOL,
          assignedUserId: null,
          stageId: firstStage.id,
          lossReasonCode: null,
          lossReasonNotes: null,
          version: { increment: 1 },
        },
      });

      await tx.leadTimelineNote.create({
        data: {
          tenantLeadId,
          userId: user.userId,
          type: LeadTimelineNoteType.STATUS_CHANGE,
          title: 'Lead devolvido ao pool',
          content: reason && reason.length > 0 ? reason : DEFAULT_UNLINK_REASON,
        },
      });
    });

    // Sem checagem de acesso aqui: quem acabou de devolver o lead já não é mais
    // o responsável, e a resposta precisa sair para ele de qualquer forma.
    const updated = await this.findDetail(tenantLeadId, user.tenantId);

    return toLeadDetailResponse(updated);
  }

  /**
   * Carrega a gaveta inteira no escopo do tenant.
   *
   * Id malformado vira 404 (e não 500 do Postgres) porque a coluna é `uuid`;
   * id de outro tenant cai no mesmo 404 de propósito.
   */
  private async findDetail(
    tenantLeadId: string,
    tenantId: string,
  ): Promise<LeadDetailRow> {
    if (!UUID_PATTERN.test(tenantLeadId)) {
      throw this.leadNotFound();
    }

    const row = await this.loadDetail(tenantLeadId, tenantId);

    if (!row) {
      throw this.leadNotFound();
    }

    return row;
  }

  /** Consulta única da gaveta — a resposta depende de todas as relações. */
  private loadDetail(tenantLeadId: string, tenantId: string) {
    return this.prisma.tenantLead.findFirst({
      where: { id: tenantLeadId, tenantId },
      // O include é montado com o tenant: contatos e datas especiais são dado
      // pessoal de quem os cadastrou, não da identidade global do `Lead`.
      include: leadDetailInclude(tenantId),
    });
  }

  private leadNotFound(): BusinessException {
    return new BusinessException(
      404,
      LEAD_DETAIL_ERROR_CODES.leadNotFound,
      'Lead não encontrado nesta corporação.',
    );
  }

  /**
   * Quem não é administrador só abre a ficha da própria carteira — o mesmo
   * escopo do funil e da busca. Sem isso, a ficha seria a porta lateral para
   * o que a tela esconde.
   *
   * O Financeiro lê qualquer negócio **ganho** do tenant (ADR-011); fora de
   * ganho o lead responde 404, como se não existisse para ele.
   */
  private assertCanRead(user: AuthUser, row: LeadDetailRow): void {
    if (user.operationalRole === 'FINANCEIRO') {
      if (!isWonDeal(row)) throw this.leadNotFound();
      return;
    }
    if (
      user.operationalRole !== 'ADMIN' &&
      row.assignedUserId !== user.userId
    ) {
      throw new BusinessException(
        403,
        LEAD_DETAIL_ERROR_CODES.forbidden,
        'Você só pode acessar as oportunidades atribuídas a você.',
      );
    }
  }

  /** Desvincular é do dono do lead ou de um Administrador. */
  private assertCanUnlink(user: AuthUser, assignedUserId: string | null): void {
    if (user.operationalRole === 'ADMIN' || assignedUserId === user.userId) {
      return;
    }

    throw new BusinessException(
      403,
      LEAD_DETAIL_ERROR_CODES.forbidden,
      'Só o responsável pelo lead ou um Administrador pode devolvê-lo ao Pool.',
    );
  }
}
