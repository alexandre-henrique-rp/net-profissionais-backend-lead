import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateTaskColumnDto,
  UpdateTaskColumnDto,
} from './dto/task-column.dto.js';
import { TASK_ERROR_CODES } from './task-errors.js';
import { isUuid } from './task-ids.js';
import { TaskPagesService } from './task-pages.service.js';

/** Coluna como o quadro a exibe. */
export interface TaskColumnResponse {
  id: string;
  page_id: string;
  name: string;
  position: number;
  color_hex: string | null;
  is_done: boolean;
}

interface Coluna {
  id: string;
  pageId: string;
  name: string;
  position: number;
  colorHex: string | null;
  isDone: boolean;
}

const COLUNA_SELECT = {
  id: true,
  pageId: true,
  name: true,
  position: true,
  colorHex: true,
  isDone: true,
} as const;

/**
 * Colunas (listas de tarefas) de uma página.
 *
 * Todos os membros da página podem criar, renomear, reordenar e excluir — é o
 * combinado com o cliente. A posição é sempre normalizada em transação: quem
 * lê o quadro nunca vê duas colunas com a mesma posição.
 */
@Injectable()
export class TaskColumnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pages: TaskPagesService,
  ) {}

  /** `POST /tasks/pages/:id/columns` — sem posição, a coluna entra no fim. */
  async create(
    user: AuthUser,
    pageId: string,
    dto: CreateTaskColumnDto,
  ): Promise<TaskColumnResponse> {
    await this.pages.assertCanReadPage(user, pageId);

    const coluna = await this.prisma.$transaction(async (tx) => {
      const criada = await tx.taskColumn.create({
        data: {
          pageId,
          name: dto.name,
          position: 0,
          colorHex: dto.color_hex ?? null,
          isDone: dto.is_done ?? false,
        },
        select: COLUNA_SELECT,
      });

      const ordenadas = await this.ordenarColunas(tx, pageId, {
        id: criada.id,
        position: dto.position,
      });

      return ordenadas.find((item) => item.id === criada.id) ?? criada;
    });

    return toColumnResponse(coluna);
  }

  /**
   * `PATCH /tasks/columns/:id` — renomear, trocar cor, marcar como concluído e
   * reordenar.
   *
   * Quando a coluna vira (ou deixa de ser) de concluído, as tarefas dela
   * acompanham: é o que mantém `completedAt` coerente com a coluna.
   */
  async update(
    user: AuthUser,
    columnId: string,
    dto: UpdateTaskColumnDto,
  ): Promise<TaskColumnResponse> {
    const coluna = await this.findColumn(columnId, user.tenantId);
    await this.pages.assertCanReadPage(user, coluna.pageId);

    const viraConcluida =
      dto.is_done !== undefined && dto.is_done !== coluna.isDone;

    const dados: Prisma.TaskColumnUpdateInput = {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.color_hex !== undefined ? { colorHex: dto.color_hex } : {}),
      ...(dto.is_done !== undefined ? { isDone: dto.is_done } : {}),
    };

    const atualizada = await this.prisma.$transaction(async (tx) => {
      if (Object.keys(dados).length > 0) {
        await tx.taskColumn.update({
          where: { id: coluna.id },
          data: dados,
        });
      }

      if (viraConcluida) {
        await tx.task.updateMany({
          where: {
            columnId: coluna.id,
            ...(dto.is_done
              ? { completedAt: null }
              : { completedAt: { not: null } }),
          },
          data: { completedAt: dto.is_done ? new Date() : null },
        });
      }

      const ordenadas = await this.ordenarColunas(
        tx,
        coluna.pageId,
        dto.position !== undefined
          ? { id: coluna.id, position: dto.position }
          : undefined,
      );

      return ordenadas.find((item) => item.id === coluna.id) ?? coluna;
    });

    return toColumnResponse(atualizada);
  }

  /**
   * `DELETE /tasks/columns/:id?move_to=` — exclui a coluna.
   *
   * Coluna vazia sai direto. Coluna com tarefa só sai com `move_to`: as
   * tarefas vão para o fim da coluna de destino, na ordem em que estavam.
   * A exclusão é lógica: a coluna some do quadro e o "Desfazer" a devolve.
   */
  async remove(
    user: AuthUser,
    columnId: string,
    moveTo?: string,
  ): Promise<{ deleted: true; id: string; moved: number }> {
    const coluna = await this.findColumn(columnId, user.tenantId);
    await this.pages.assertCanReadPage(user, coluna.pageId);

    const tarefas = await this.prisma.task.count({
      where: { columnId: coluna.id, deletedAt: null },
    });

    if (tarefas > 0 && !moveTo) {
      throw new BusinessException(
        422,
        TASK_ERROR_CODES.columnNotEmpty,
        `Esta coluna ainda tem ${tarefas} ${
          tarefas === 1 ? 'tarefa' : 'tarefas'
        }. Escolha para onde elas vão antes de excluir.`,
        { tasks: tarefas },
      );
    }

    const destino = moveTo
      ? await this.findColumnInPage(moveTo, coluna.pageId)
      : null;

    if (moveTo && !destino) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.columnNotFound,
        'A coluna de destino não existe nesta página.',
      );
    }

    if (destino && destino.id === coluna.id) {
      throw new BusinessException(
        422,
        TASK_ERROR_CODES.columnNotEmpty,
        'Escolha outra coluna para receber as tarefas.',
        { tasks: tarefas },
      );
    }

    const colunaDestino = destino;

    await this.prisma.$transaction(async (tx) => {
      if (colunaDestino && tarefas > 0) {
        const { _max } = await tx.task.aggregate({
          where: { columnId: colunaDestino.id, deletedAt: null },
          _max: { position: true },
        });
        const base = (_max.position ?? -1) + 1;
        const alvos = await tx.task.findMany({
          where: { columnId: coluna.id, deletedAt: null },
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          select: { id: true, completedAt: true },
        });

        for (const [index, tarefa] of alvos.entries()) {
          await tx.task.update({
            where: { id: tarefa.id },
            data: {
              columnId: colunaDestino.id,
              position: base + index,
              completedAt: colunaDestino.isDone
                ? (tarefa.completedAt ?? new Date())
                : null,
            },
          });
        }
      }

      await tx.taskColumn.update({
        where: { id: coluna.id },
        data: { deletedAt: new Date() },
      });
      await this.ordenarColunas(tx, coluna.pageId);
    });

    return { deleted: true, id: coluna.id, moved: colunaDestino ? tarefas : 0 };
  }

  /**
   * `POST /tasks/columns/:id/restore` — desfaz a exclusão.
   *
   * A coluna volta para o fim da página. Quem foi movido na exclusão continua
   * na coluna de destino: devolver cada tarefa exigiria guardar onde ela estava.
   */
  async restore(user: AuthUser, columnId: string): Promise<TaskColumnResponse> {
    const coluna = await this.findDeletedColumn(columnId, user.tenantId);
    await this.pages.assertCanReadPage(user, coluna.pageId);

    const restaurada = await this.prisma.$transaction(async (tx) => {
      await tx.taskColumn.update({
        where: { id: coluna.id },
        data: { deletedAt: null },
      });

      const ordenadas = await this.ordenarColunas(tx, coluna.pageId);

      return ordenadas.find((item) => item.id === coluna.id) ?? coluna;
    });

    return toColumnResponse(restaurada);
  }

  // ------------------------------------------------------------------ interno

  private async findColumn(id: string, tenantId: string): Promise<Coluna> {
    const coluna = isUuid(id)
      ? await this.prisma.taskColumn.findFirst({
          where: { id, deletedAt: null, page: { tenantId, deletedAt: null } },
          select: COLUNA_SELECT,
        })
      : null;

    if (!coluna) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.columnNotFound,
        'Coluna não encontrada nesta corporação.',
      );
    }

    return coluna;
  }

  /** Coluna já excluída — só o "Desfazer" chega aqui. */
  private async findDeletedColumn(
    id: string,
    tenantId: string,
  ): Promise<Coluna> {
    const coluna = isUuid(id)
      ? await this.prisma.taskColumn.findFirst({
          where: { id, deletedAt: { not: null }, page: { tenantId } },
          select: COLUNA_SELECT,
        })
      : null;

    if (!coluna) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.columnNotFound,
        'Coluna não encontrada nesta corporação.',
      );
    }

    return coluna;
  }

  private async findColumnInPage(
    id: string,
    pageId: string,
  ): Promise<Coluna | null> {
    if (!isUuid(id)) return null;

    return this.prisma.taskColumn.findFirst({
      where: { id, pageId, deletedAt: null, page: { deletedAt: null } },
      select: COLUNA_SELECT,
    });
  }

  /**
   * Ordem final das colunas da página, renumeradas em 0..n-1.
   *
   * Com `inserir`, a coluna informada entra na posição pedida (ou no fim, sem
   * posição) e as demais cedem lugar — é o que torna "mover para a posição 2"
   * determinístico mesmo quando outra coluna já estava na 2.
   */
  private async ordenarColunas(
    tx: Prisma.TransactionClient,
    pageId: string,
    inserir?: { id: string; position?: number },
  ): Promise<Coluna[]> {
    const todas = await tx.taskColumn.findMany({
      where: { pageId, deletedAt: null },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: COLUNA_SELECT,
    });

    let ordem = todas;

    if (inserir) {
      const movida = todas.find((item) => item.id === inserir.id);
      const semMovida = todas.filter((item) => item.id !== inserir.id);
      const posicao =
        inserir.position === undefined
          ? semMovida.length
          : Math.min(Math.max(inserir.position, 0), semMovida.length);

      ordem = [...semMovida];

      if (movida) ordem.splice(posicao, 0, movida);
    }

    for (const [index, coluna] of ordem.entries()) {
      if (coluna.position !== index) {
        await tx.taskColumn.update({
          where: { id: coluna.id },
          data: { position: index },
        });
      }
    }

    return ordem.map((coluna, index) => ({ ...coluna, position: index }));
  }
}

/** `TaskColumn` do Prisma → coluna como o quadro exibe. */
function toColumnResponse(coluna: Coluna): TaskColumnResponse {
  return {
    id: coluna.id,
    page_id: coluna.pageId,
    name: coluna.name,
    position: coluna.position,
    color_hex: coluna.colorHex,
    is_done: coluna.isDone,
  };
}
