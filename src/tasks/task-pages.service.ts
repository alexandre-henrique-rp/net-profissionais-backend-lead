import { Injectable, Optional } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeEventsService } from '../realtime/realtime-events.service.js';
import type {
  AddTaskPageMembersDto,
  CreateTaskPageDto,
  UpdateTaskPageDto,
} from './dto/task-page.dto.js';
import { TaskAccessService } from './task-access.service.js';
import { TASK_ERROR_CODES } from './task-errors.js';

/** Página de tarefas como a sidebar e a tela de gestão exibem. */
export interface TaskPageResponse {
  id: string;
  name: string;
  description: string | null;
  position: number;
  archived_at: Date | null;
  created_at: Date;
  created_by: { id: string; name: string } | null;
  members_count: number;
}

/** Membro de uma página. */
export interface TaskPageMemberResponse {
  user_id: string;
  name: string;
  email: string;
  added_at: Date;
}

interface PaginaComContagem {
  id: string;
  name: string;
  description: string | null;
  position: number;
  archivedAt: Date | null;
  createdAt: Date;
  createdBy: { id: string; name: string } | null;
  _count: { members: number };
}

const PAGINA_SELECT = {
  id: true,
  name: true,
  description: true,
  position: true,
  archivedAt: true,
  createdAt: true,
  createdBy: { select: { id: true, name: true } },
  _count: { select: { members: true } },
} as const;

/**
 * Páginas de tarefas e seus membros.
 *
 * Só o Administrador cria, edita, exclui página e escolhe membros. Ler a
 * página e a lista de membros é de quem é membro — o Admin passa por cima.
 * Página de outra corporação responde 404; página da qual a pessoa não é
 * membro responde 403.
 */
@Injectable()
export class TaskPagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: TaskAccessService,
    @Optional() private readonly realtime?: RealtimeEventsService,
  ) {}

  /** `GET /tasks/pages` — Admin vê todas; a pessoa vê as de que é membro. */
  async list(user: AuthUser): Promise<TaskPageResponse[]> {
    await this.access.assertModuleAccess(user);

    const paginas = await this.prisma.taskPage.findMany({
      where:
        user.operationalRole === 'ADMIN'
          ? { tenantId: user.tenantId, deletedAt: null }
          : {
              tenantId: user.tenantId,
              deletedAt: null,
              members: { some: { userId: user.userId } },
            },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      select: PAGINA_SELECT,
    });

    return paginas.map(toPageResponse);
  }

  /** `POST /tasks/pages` — o Administrador cria a página; sem posição, vai para o fim. */
  async create(
    user: AuthUser,
    dto: CreateTaskPageDto,
  ): Promise<TaskPageResponse> {
    this.assertAdmin(user);

    const { _max } = await this.prisma.taskPage.aggregate({
      where: { tenantId: user.tenantId, deletedAt: null },
      _max: { position: true },
    });

    const pagina = await this.prisma.taskPage.create({
      data: {
        tenantId: user.tenantId,
        name: dto.name,
        description: dto.description ?? null,
        position: dto.position ?? (_max.position ?? -1) + 1,
        createdById: user.userId,
      },
      select: PAGINA_SELECT,
    });

    this.emitPagesChanged(user.tenantId, {
      scope: 'pages',
      action: 'created',
      page_id: pagina.id,
    });

    return toPageResponse(pagina);
  }

  /** `PATCH /tasks/pages/:id` — o Administrador edita a página. */
  async update(
    user: AuthUser,
    id: string,
    dto: UpdateTaskPageDto,
  ): Promise<TaskPageResponse> {
    this.assertAdmin(user);
    await this.findPage(id, user.tenantId);

    const pagina = await this.prisma.taskPage.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description || null }
          : {}),
        ...(dto.position !== undefined ? { position: dto.position } : {}),
      },
      select: PAGINA_SELECT,
    });

    this.emitPagesChanged(user.tenantId, {
      scope: 'pages',
      action: 'updated',
      page_id: pagina.id,
    });

    return toPageResponse(pagina);
  }

  /**
   * `DELETE /tasks/pages/:id` — o Administrador exclui a página.
   *
   * A exclusão é lógica: marca a página, as colunas e as tarefas ativas com o
   * mesmo carimbo `deletedAt` na mesma transação. Assim a página some do menu
   * e das leituras, suas tarefas saem de todas as consultas e o "Desfazer"
   * devolve exatamente o conjunto excluído junto com a página.
   */
  async remove(
    user: AuthUser,
    id: string,
  ): Promise<{ deleted: true; id: string }> {
    this.assertAdmin(user);
    await this.findPage(id, user.tenantId);

    const deletedAt = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.task.updateMany({
        where: { pageId: id, tenantId: user.tenantId, deletedAt: null },
        data: { deletedAt },
      });

      await tx.taskColumn.updateMany({
        where: { pageId: id, deletedAt: null },
        data: { deletedAt },
      });

      await tx.taskPage.update({
        where: { id },
        data: { deletedAt },
      });
    });

    this.emitPagesChanged(user.tenantId, {
      scope: 'pages',
      action: 'deleted',
      page_id: id,
    });

    return { deleted: true, id };
  }

  /** `POST /tasks/pages/:id/restore` — desfaz a exclusão da página. */
  async restore(user: AuthUser, id: string): Promise<TaskPageResponse> {
    this.assertAdmin(user);

    const pagina = await this.prisma.taskPage.findFirst({
      where: { id, tenantId: user.tenantId, deletedAt: { not: null } },
      select: { id: true, deletedAt: true },
    });

    if (!pagina || !pagina.deletedAt) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.pageNotFound,
        'Página de tarefas não encontrada nesta corporação.',
      );
    }

    const excluidaEm = pagina.deletedAt;

    const restaurada = await this.prisma.$transaction(async (tx) => {
      const page = await tx.taskPage.update({
        where: { id },
        data: { deletedAt: null },
        select: PAGINA_SELECT,
      });

      await tx.taskColumn.updateMany({
        where: { pageId: id, deletedAt: excluidaEm },
        data: { deletedAt: null },
      });

      await tx.task.updateMany({
        where: { pageId: id, tenantId: user.tenantId, deletedAt: excluidaEm },
        data: { deletedAt: null },
      });

      return page;
    });

    this.emitPagesChanged(user.tenantId, {
      scope: 'pages',
      action: 'restored',
      page_id: restaurada.id,
    });

    return toPageResponse(restaurada);
  }

  /** `GET /tasks/pages/:id/members` — membro ou Administrador. */
  async listMembers(
    user: AuthUser,
    pageId: string,
  ): Promise<TaskPageMemberResponse[]> {
    await this.assertCanReadPage(user, pageId);

    return this.members(pageId);
  }

  /**
   * Página que a pessoa pode abrir: módulo liberado, página da corporação e
   * vínculo de membro (o Admin passa por cima).
   *
   * É o que os outros serviços do módulo usam antes de tocar em coluna ou
   * tarefa — a regra de acesso fica num lugar só.
   */
  async assertCanReadPage(user: AuthUser, pageId: string) {
    await this.access.assertModuleAccess(user);
    const pagina = await this.findPage(pageId, user.tenantId);
    await this.assertMemberOrAdmin(user, pageId);

    return pagina;
  }

  /**
   * `POST /tasks/pages/:id/members` — o Administrador escolhe quem entra.
   *
   * Idempotente (`skipDuplicates`): repetir não duplica nem erra. Quem é
   * colaborador ativo e ainda não tem acesso ao módulo Tarefas recebe o
   * acesso na mesma transação (Admin já tem acesso implícito).
   */
  async addMembers(
    user: AuthUser,
    pageId: string,
    dto: AddTaskPageMembersDto,
  ): Promise<TaskPageMemberResponse[]> {
    this.assertAdmin(user);
    await this.findPage(pageId, user.tenantId);

    const unicos = [...new Set(dto.user_ids)];
    const elegiveis = await this.assertEligibleMembers(user.tenantId, unicos);
    const paraLiberarAcesso = elegiveis
      .filter((pessoa) => pessoa.operationalRole !== 'ADMIN')
      .map((pessoa) => pessoa.id);

    await this.prisma.$transaction(async (tx) => {
      if (paraLiberarAcesso.length > 0) {
        await tx.taskAccess.createMany({
          data: paraLiberarAcesso.map((userId) => ({
            tenantId: user.tenantId,
            userId,
            grantedById: user.userId,
          })),
          skipDuplicates: true,
        });
      }

      await tx.taskPageMember.createMany({
        data: unicos.map((userId) => ({ pageId, userId })),
        skipDuplicates: true,
      });
    });

    this.emitPagesChanged(user.tenantId, {
      scope: 'members',
      action: 'added',
      page_id: pageId,
      user_ids: unicos,
    });

    return this.members(pageId);
  }

  /** `DELETE /tasks/pages/:id/members/:userId` — o Administrador tira alguém da página. */
  async removeMember(
    user: AuthUser,
    pageId: string,
    userId: string,
  ): Promise<{ deleted: true; page_id: string; user_id: string }> {
    this.assertAdmin(user);
    await this.findPage(pageId, user.tenantId);

    const removidos = await this.prisma.taskPageMember.deleteMany({
      where: { pageId, userId },
    });

    if (removidos.count === 0) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.memberNotFound,
        'Esta pessoa não é membro desta página de tarefas.',
      );
    }

    this.emitPagesChanged(user.tenantId, {
      scope: 'members',
      action: 'removed',
      page_id: pageId,
      user_id: userId,
    });

    return { deleted: true, page_id: pageId, user_id: userId };
  }

  // ------------------------------------------------------------------ interno

  private async members(pageId: string): Promise<TaskPageMemberResponse[]> {
    const membros = await this.prisma.taskPageMember.findMany({
      where: { pageId },
      orderBy: { createdAt: 'asc' },
      select: {
        createdAt: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });

    return membros.map((membro) => ({
      user_id: membro.user.id,
      name: membro.user.name,
      email: membro.user.email,
      added_at: membro.createdAt,
    }));
  }

  private async findPage(id: string, tenantId: string) {
    const pagina = await this.prisma.taskPage.findFirst({
      where: { id, tenantId, deletedAt: null },
      select: { id: true, name: true, description: true },
    });

    if (!pagina) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.pageNotFound,
        'Página de tarefas não encontrada nesta corporação.',
      );
    }

    return pagina;
  }

  private async assertMemberOrAdmin(
    user: AuthUser,
    pageId: string,
  ): Promise<void> {
    if (user.operationalRole === 'ADMIN') {
      return;
    }

    const vinculo = await this.prisma.taskPageMember.findFirst({
      where: { pageId, userId: user.userId },
      select: { id: true },
    });

    if (!vinculo) {
      throw new BusinessException(
        403,
        TASK_ERROR_CODES.forbidden,
        'Você não é membro desta página de tarefas.',
      );
    }
  }

  /**
   * Só entra como membro quem é pessoa ativa da corporação. Quem ainda não
   * tinha acesso ao módulo Tarefas passa a receber automaticamente em
   * `addMembers`, então o vínculo de módulo deixa de ser pré-requisito aqui.
   */
  private async assertEligibleMembers(
    tenantId: string,
    userIds: string[],
  ): Promise<{ id: string; status: string; operationalRole: string }[]> {
    const unicos = [...new Set(userIds)];
    const usuarios = await this.prisma.user.findMany({
      where: { tenantId, id: { in: unicos } },
      select: { id: true, status: true, operationalRole: true },
    });

    const porId = new Map(usuarios.map((usuario) => [usuario.id, usuario]));

    const invalidos = unicos.filter((id) => {
      const usuario = porId.get(id);

      return !usuario || usuario.status !== 'ACTIVE';
    });

    if (invalidos.length > 0) {
      throw new BusinessException(
        422,
        TASK_ERROR_CODES.invalidUsers,
        'Só pessoas ativas desta corporação podem ser membros.',
        { user_ids: invalidos },
      );
    }

    return unicos.map((id) => porId.get(id)!);
  }

  private assertAdmin(user: AuthUser): void {
    if (user.operationalRole === 'ADMIN') {
      return;
    }

    throw new BusinessException(
      403,
      TASK_ERROR_CODES.forbidden,
      'Somente o Administrador gerencia as páginas de tarefas.',
    );
  }

  private emitPagesChanged(
    tenantId: string,
    payload: Record<string, unknown>,
  ): void {
    this.realtime?.emit({
      tenantId,
      type: 'tasks.changed',
      payload,
    });
  }
}

/** `TaskPage` do Prisma → página como a tela exibe. */
function toPageResponse(pagina: PaginaComContagem): TaskPageResponse {
  return {
    id: pagina.id,
    name: pagina.name,
    description: pagina.description,
    position: pagina.position,
    archived_at: pagina.archivedAt,
    created_at: pagina.createdAt,
    created_by: pagina.createdBy
      ? { id: pagina.createdBy.id, name: pagina.createdBy.name }
      : null,
    members_count: pagina._count.members,
  };
}
