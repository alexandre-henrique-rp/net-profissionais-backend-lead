import { Injectable, Optional } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeEventsService } from '../realtime/realtime-events.service.js';
import type { GrantTaskAccessDto } from './dto/task-access.dto.js';
import { TASK_ERROR_CODES } from './task-errors.js';

/** Pessoa com acesso ao módulo, como a tela de gestão exibe. */
export interface TaskAccessResponse {
  user_id: string;
  name: string;
  email: string;
  /** Quem concedeu; `null` quando a pessoa que concedeu foi excluída. */
  granted_by: { id: string; name: string } | null;
  created_at: Date;
}

interface AcessoComPessoas {
  createdAt: Date;
  user: { id: string; name: string; email: string };
  grantedBy: { id: string; name: string } | null;
}

/**
 * Acesso ao módulo Tarefas — a primeira das duas fontes de permissão.
 *
 * `TaskAccess` libera o **módulo** (é o que faz o menu "Tarefa" aparecer);
 * `TaskPageMember` libera uma **página**. Ter acesso ao módulo não dá acesso a
 * página nenhuma, e quem é Administrador tem acesso implícito: sem isso ninguém
 * concederia o primeiro acesso.
 */
@Injectable()
export class TaskAccessService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly realtime?: RealtimeEventsService,
  ) {}

  /**
   * `GET /tasks/access/me` — o menu "Tarefa" só aparece com `has_access`.
   *
   * Responde 200 mesmo sem acesso: a sidebar decide com o booleano, sem um 403
   * no console a cada carregamento.
   */
  async myAccess(user: AuthUser): Promise<{ has_access: boolean }> {
    if (user.operationalRole === 'ADMIN') {
      return { has_access: true };
    }

    const acesso = await this.prisma.taskAccess.findFirst({
      where: { tenantId: user.tenantId, userId: user.userId },
      select: { id: true },
    });

    return { has_access: acesso !== null };
  }

  /** `GET /tasks/access` — quem tem acesso ao módulo (Administrador). */
  async list(user: AuthUser): Promise<TaskAccessResponse[]> {
    this.assertAdmin(user);

    const acessos = await this.prisma.taskAccess.findMany({
      where: { tenantId: user.tenantId },
      orderBy: { createdAt: 'asc' },
      select: this.selectComPessoas,
    });

    return acessos.map(toAccessResponse);
  }

  /**
   * `POST /tasks/access` — concede acesso (Administrador).
   *
   * Idempotente: repetir não duplica nem erra — a unicidade está no banco
   * (`@@unique([tenantId, userId])`) e o `upsert` absorve a repetição.
   */
  async grant(
    user: AuthUser,
    dto: GrantTaskAccessDto,
  ): Promise<TaskAccessResponse> {
    this.assertAdmin(user);
    await this.assertActiveUsers(user.tenantId, [dto.user_id]);

    const acesso = await this.prisma.taskAccess.upsert({
      where: {
        tenantId_userId: { tenantId: user.tenantId, userId: dto.user_id },
      },
      update: {},
      create: {
        tenantId: user.tenantId,
        userId: dto.user_id,
        grantedById: user.userId,
      },
      select: this.selectComPessoas,
    });

    this.realtime?.emit({
      tenantId: user.tenantId,
      userId: dto.user_id,
      type: 'tasks.changed',
      payload: {
        scope: 'access',
        action: 'granted',
        user_id: dto.user_id,
      },
    });

    return toAccessResponse(acesso);
  }

  /**
   * `DELETE /tasks/access/:userId` — revoga o acesso (Administrador).
   *
   * Remove junto os vínculos de membro nas páginas da corporação: sem isso
   * sobraria membro sem acesso ao módulo, invisível na tela e sem explicação.
   */
  async revoke(
    user: AuthUser,
    userId: string,
  ): Promise<{ deleted: true; user_id: string; memberships_removed: number }> {
    this.assertAdmin(user);

    const acesso = await this.prisma.taskAccess.findFirst({
      where: { tenantId: user.tenantId, userId },
      select: { id: true },
    });

    if (!acesso) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.accessNotFound,
        'Esta pessoa não tem acesso ao módulo Tarefas.',
      );
    }

    const memberships = await this.prisma.$transaction(async (tx) => {
      const removidos = await tx.taskPageMember.deleteMany({
        where: { userId, page: { tenantId: user.tenantId } },
      });
      await tx.taskAccess.delete({ where: { id: acesso.id } });

      return removidos.count;
    });

    this.realtime?.emit({
      tenantId: user.tenantId,
      userId,
      type: 'tasks.changed',
      payload: {
        scope: 'access',
        action: 'revoked',
        user_id: userId,
      },
    });

    return { deleted: true, user_id: userId, memberships_removed: memberships };
  }

  /** Acesso ao módulo: Admin passa sem linha; os demais precisam de `TaskAccess`. */
  async assertModuleAccess(user: AuthUser): Promise<void> {
    if (user.operationalRole === 'ADMIN') {
      return;
    }

    const acesso = await this.prisma.taskAccess.findFirst({
      where: { tenantId: user.tenantId, userId: user.userId },
      select: { id: true },
    });

    if (!acesso) {
      throw new BusinessException(
        403,
        TASK_ERROR_CODES.forbidden,
        'Você não tem acesso ao módulo Tarefas.',
      );
    }
  }

  /** Só pessoas ativas da corporação recebem acesso ao módulo. */
  async assertActiveUsers(tenantId: string, userIds: string[]): Promise<void> {
    const unicos = [...new Set(userIds)];
    const encontrados = await this.prisma.user.findMany({
      where: { tenantId, id: { in: unicos }, status: 'ACTIVE' },
      select: { id: true },
    });

    const validos = new Set(encontrados.map((encontrado) => encontrado.id));
    const invalidos = unicos.filter((id) => !validos.has(id));

    if (invalidos.length > 0) {
      throw new BusinessException(
        422,
        TASK_ERROR_CODES.invalidUsers,
        'Só pessoas ativas desta corporação podem entrar no módulo Tarefas.',
        { user_ids: invalidos },
      );
    }
  }

  private readonly selectComPessoas = {
    createdAt: true,
    user: { select: { id: true, name: true, email: true } },
    grantedBy: { select: { id: true, name: true } },
  } as const;

  private assertAdmin(user: AuthUser): void {
    if (user.operationalRole === 'ADMIN') {
      return;
    }

    throw new BusinessException(
      403,
      TASK_ERROR_CODES.forbidden,
      'Somente o Administrador gerencia o acesso ao módulo Tarefas.',
    );
  }
}

/** `TaskAccess` do Prisma → acesso como a tela exibe. */
function toAccessResponse(acesso: AcessoComPessoas): TaskAccessResponse {
  return {
    user_id: acesso.user.id,
    name: acesso.user.name,
    email: acesso.user.email,
    granted_by: acesso.grantedBy
      ? { id: acesso.grantedBy.id, name: acesso.grantedBy.name }
      : null,
    created_at: acesso.createdAt,
  };
}
