import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateTaskLabelDto,
  UpdateTaskLabelDto,
} from './dto/task-label.dto.js';
import { TASK_ERROR_CODES } from './task-errors.js';
import { isUuid } from './task-ids.js';
import { TaskPagesService } from './task-pages.service.js';

/** Etiqueta como o seletor e o card a exibem. */
export interface TaskLabelResponse {
  id: string;
  page_id: string;
  name: string;
  color_hex: string;
}

const LABEL_SELECT = {
  id: true,
  pageId: true,
  name: true,
  colorHex: true,
} as const;

interface Etiqueta {
  id: string;
  pageId: string;
  name: string;
  colorHex: string;
}

/**
 * Etiquetas (marcadores) da página.
 *
 * A etiqueta é da página e o nome é único nela; o vínculo com a tarefa é uma
 * tabela própria (`TaskLabelLink`), então excluir a etiqueta remove os vínculos.
 */
@Injectable()
export class TaskLabelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pages: TaskPagesService,
  ) {}

  /** `GET /tasks/pages/:id/labels` — as etiquetas da página, por nome. */
  async list(user: AuthUser, pageId: string): Promise<TaskLabelResponse[]> {
    await this.pages.assertCanReadPage(user, pageId);

    const etiquetas = await this.prisma.taskLabel.findMany({
      where: { pageId },
      orderBy: { name: 'asc' },
      select: LABEL_SELECT,
    });

    return etiquetas.map(toLabelResponse);
  }

  /** `POST /tasks/pages/:id/labels` — nome repetido na página é recusado. */
  async create(
    user: AuthUser,
    pageId: string,
    dto: CreateTaskLabelDto,
  ): Promise<TaskLabelResponse> {
    await this.pages.assertCanReadPage(user, pageId);
    await this.assertNameFree(pageId, dto.name);

    const criada = await this.prisma.taskLabel.create({
      data: { pageId, name: dto.name, colorHex: dto.color_hex },
      select: LABEL_SELECT,
    });

    return toLabelResponse(criada);
  }

  /** `PATCH /tasks/labels/:id` — renomear e trocar a cor. */
  async update(
    user: AuthUser,
    labelId: string,
    dto: UpdateTaskLabelDto,
  ): Promise<TaskLabelResponse> {
    const etiqueta = await this.findLabel(user, labelId);

    if (dto.name !== undefined && dto.name !== etiqueta.name) {
      await this.assertNameFree(etiqueta.pageId, dto.name, etiqueta.id);
    }

    const atualizada = await this.prisma.taskLabel.update({
      where: { id: etiqueta.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.color_hex !== undefined ? { colorHex: dto.color_hex } : {}),
      },
      select: LABEL_SELECT,
    });

    return toLabelResponse(atualizada);
  }

  /** `DELETE /tasks/labels/:id` — os vínculos com as tarefas vão junto. */
  async remove(
    user: AuthUser,
    labelId: string,
  ): Promise<{ deleted: true; id: string }> {
    const etiqueta = await this.findLabel(user, labelId);

    await this.prisma.taskLabel.delete({ where: { id: etiqueta.id } });

    return { deleted: true, id: etiqueta.id };
  }

  // ------------------------------------------------------------------ interno

  private async findLabel(user: AuthUser, labelId: string): Promise<Etiqueta> {
    const etiqueta = isUuid(labelId)
      ? await this.prisma.taskLabel.findFirst({
          where: {
            id: labelId,
            page: { tenantId: user.tenantId, deletedAt: null },
          },
          select: LABEL_SELECT,
        })
      : null;

    if (!etiqueta) {
      throw new BusinessException(
        404,
        TASK_ERROR_CODES.labelNotFound,
        'Etiqueta não encontrada nesta corporação.',
      );
    }

    await this.pages.assertCanReadPage(user, etiqueta.pageId);

    return etiqueta;
  }

  private async assertNameFree(
    pageId: string,
    name: string,
    ignoreId?: string,
  ): Promise<void> {
    const existente = await this.prisma.taskLabel.findFirst({
      where: {
        pageId,
        name,
        ...(ignoreId ? { id: { not: ignoreId } } : {}),
      },
      select: { id: true },
    });

    if (existente) {
      throw new BusinessException(
        409,
        TASK_ERROR_CODES.labelNameInUse,
        `Já existe uma etiqueta com o nome "${name}" nesta página.`,
      );
    }
  }
}

/** `TaskLabel` do Prisma → etiqueta como a tela exibe. */
function toLabelResponse(etiqueta: Etiqueta): TaskLabelResponse {
  return {
    id: etiqueta.id,
    page_id: etiqueta.pageId,
    name: etiqueta.name,
    color_hex: etiqueta.colorHex,
  };
}
