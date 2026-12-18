import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { escapeLikeTerm } from '../common/text/ilike.js';
import { wonDealConditions } from '../finance/won-stage.js';
import type { Prisma } from '../generated/prisma/client.js';
import { POOL_STATUSES } from '../leads/leads.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  SEARCH_GROUP_LIMIT,
  SEARCH_TOTAL_LIMIT,
  type SearchQueryDto,
} from './dto/search-query.dto.js';

/** Lead encontrado: o `id` é o da oportunidade (`TenantLead`), que é o que o funil abre. */
export interface SearchLeadResult {
  id: string;
  company_name: string | null;
  trade_name: string | null;
  contact_name: string | null;
  stage_name: string;
  assigned_user_name: string | null;
}

/** Evento da agenda encontrado. */
export interface SearchAgendaResult {
  id: string;
  title: string;
  starts_at: Date;
  owner_name: string;
  scope: 'GENERAL' | 'PERSONAL';
  owner_user_id: string;
}

/** Tarefa encontrada, com a página para o link. */
export interface SearchTaskResult {
  id: string;
  title: string;
  page_id: string;
  page_name: string;
  due_at: Date | null;
}

export interface SearchResponse {
  leads: SearchLeadResult[];
  agenda: SearchAgendaResult[];
  tarefas: SearchTaskResult[];
}

/**
 * Corta a resposta no teto total, na ordem de prioridade da tela.
 *
 * Só morde quando o limite por grupo passa de 6 — com o padrão de 5, os três
 * grupos somam no máximo 15.
 */
export function cortarNoTeto(grupos: SearchResponse): SearchResponse {
  const total =
    grupos.leads.length + grupos.agenda.length + grupos.tarefas.length;

  if (total <= SEARCH_TOTAL_LIMIT) {
    return grupos;
  }

  const leads = grupos.leads.slice(0, SEARCH_TOTAL_LIMIT);
  const agenda = grupos.agenda.slice(
    0,
    Math.max(0, SEARCH_TOTAL_LIMIT - leads.length),
  );
  const tarefas = grupos.tarefas.slice(
    0,
    Math.max(0, SEARCH_TOTAL_LIMIT - leads.length - agenda.length),
  );

  return { leads, agenda, tarefas };
}

/**
 * Busca geral (`GET /search`, plano §6).
 *
 * Três consultas em paralelo — uma por grupo. Leads e tarefas carregam o
 * escopo de quem pergunta na própria query: a busca não pode ser uma porta
 * lateral para a carteira alheia. A agenda é compartilhada e a busca acompanha
 * a tela: traz os eventos da corporação inteira. Os curingas do `ILIKE` são
 * escapados e os contatos só entram com o `tenantId` da sessão (LGPD).
 */
@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(user: AuthUser, query: SearchQueryDto): Promise<SearchResponse> {
    const term = escapeLikeTerm(query.q.trim());
    const limit = query.limit ?? SEARCH_GROUP_LIMIT;
    const isAdmin = user.operationalRole === 'ADMIN';

    const [leads, agenda, tarefas] = await Promise.all([
      this.searchLeads(user, term, limit, isAdmin),
      this.searchAgenda(user, term, limit),
      this.searchTasks(user, term, limit, isAdmin),
    ]);

    return cortarNoTeto({ leads, agenda, tarefas });
  }

  /**
   * Escopo de leads por papel: o Administrador vê a corporação inteira; o
   * Financeiro vê o Pool e os negócios ganhos do tenant (ADR-011); os demais
   * só encontram a própria carteira.
   */
  private leadScope(
    user: AuthUser,
    isAdmin: boolean,
  ): Prisma.TenantLeadWhereInput {
    if (isAdmin) return {};
    if (user.operationalRole === 'FINANCEIRO') {
      return {
        OR: [{ status: { in: POOL_STATUSES } }, wonDealConditions()],
      };
    }
    return { assignedUserId: user.userId };
  }

  private async searchLeads(
    user: AuthUser,
    term: string,
    limit: number,
    isAdmin: boolean,
  ): Promise<SearchLeadResult[]> {
    const digits = term.replace(/\D/g, '');
    const conditions: Prisma.LeadWhereInput[] = [
      { companyName: { contains: term, mode: 'insensitive' } },
      { tradeName: { contains: term, mode: 'insensitive' } },
      {
        contacts: {
          some: {
            tenantId: user.tenantId,
            name: { contains: term, mode: 'insensitive' },
          },
        },
      },
      {
        contacts: {
          some: {
            tenantId: user.tenantId,
            email: { contains: term, mode: 'insensitive' },
          },
        },
      },
    ];

    if (digits.length >= 3) {
      conditions.push(
        { cnpj: { contains: digits } },
        { cpf: { contains: digits } },
        {
          contacts: {
            some: {
              tenantId: user.tenantId,
              phone: { contains: digits },
            },
          },
        },
      );
    }

    const rows = await this.prisma.tenantLead.findMany({
      where: {
        tenantId: user.tenantId,
        ...this.leadScope(user, isAdmin),
        lead: { is: { OR: conditions } },
      },
      select: {
        id: true,
        lead: {
          select: {
            companyName: true,
            tradeName: true,
            contacts: {
              where: { tenantId: user.tenantId },
              orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
              take: 1,
              select: { name: true },
            },
          },
        },
        stage: { select: { name: true } },
        assignedUser: { select: { name: true } },
      },
      orderBy: [
        { lastContactAt: { sort: 'desc', nulls: 'last' } },
        { createdAt: 'desc' },
      ],
      take: limit,
    });

    return rows.map((row) => ({
      id: row.id,
      company_name: row.lead.companyName,
      trade_name: row.lead.tradeName,
      contact_name: row.lead.contacts[0]?.name ?? null,
      stage_name: row.stage.name,
      assigned_user_name: row.assignedUser?.name ?? null,
    }));
  }

  private async searchAgenda(
    user: AuthUser,
    term: string,
    limit: number,
  ): Promise<SearchAgendaResult[]> {
    const scopeFilter: Prisma.AgendaEventWhereInput =
      user.operationalRole === 'FINANCEIRO'
        ? { scope: 'PERSONAL', ownerUserId: user.userId }
        : user.operationalRole === 'ADMIN'
          ? {}
          : {
              OR: [
                { scope: 'GENERAL' },
                { scope: 'PERSONAL', ownerUserId: user.userId },
              ],
            };

    const rows = await this.prisma.agendaEvent.findMany({
      where: {
        tenantId: user.tenantId,
        deletedAt: null,
        ...scopeFilter,
        title: { contains: term, mode: 'insensitive' },
      },
      select: {
        id: true,
        title: true,
        startsAt: true,
        scope: true,
        ownerUserId: true,
        owner: { select: { name: true } },
      },
      orderBy: { startsAt: 'asc' },
      take: limit,
    });

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      starts_at: row.startsAt,
      owner_name: row.owner.name,
      scope: row.scope ?? 'GENERAL',
      owner_user_id: row.ownerUserId,
    }));
  }

  private async searchTasks(
    user: AuthUser,
    term: string,
    limit: number,
    isAdmin: boolean,
  ): Promise<SearchTaskResult[]> {
    const rows = await this.prisma.task.findMany({
      where: {
        tenantId: user.tenantId,
        // Item excluído não aparece na busca, nem o que está em página ou
        // coluna excluída.
        deletedAt: null,
        column: { deletedAt: null },
        page: {
          deletedAt: null,
          // Acesso ao módulo não dá acesso a página: a tarefa precisa ser de
          // que a pessoa é responsável numa página de que é membro.
          ...(isAdmin ? {} : { members: { some: { userId: user.userId } } }),
        },
        ...(isAdmin ? {} : { assigneeId: user.userId }),
        title: { contains: term, mode: 'insensitive' },
      },
      select: {
        id: true,
        title: true,
        dueAt: true,
        page: { select: { id: true, name: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: limit,
    });

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      page_id: row.page.id,
      page_name: row.page.name,
      due_at: row.dueAt,
    }));
  }
}
