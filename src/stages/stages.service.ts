import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreatePatternStageDto,
  CreateStageDto,
  UpdatePatternStageDto,
  UpdateStageDto,
} from './dto/stage.dto.js';

/** Coluna do Kanban como a tela a exibe. */
export interface StageResponse {
  id: string;
  name: string;
  /** Identificador técnico — no board pessoal é derivado do canônico. */
  code: string;
  /** Coluna do padrão à qual esta se ancora (`null` = sem âncora). */
  canonical_code: string | null;
  position: number;
  color_hex: string;
  is_lost_stage: boolean;
  /** `true` = coluna pessoal do vendedor; `false` = coluna do padrão. */
  is_personal: boolean;
  owner_id: string | null;
}

/** Board do vendedor + padrão da corporação. */
export interface StagesBoard {
  /** Colunas pessoais do usuário — é o Kanban que ele vê. */
  personal: StageResponse[];
  /** Colunas canônicas do padrão (Administrador). */
  pattern: StageResponse[];
}

/** Erros de contrato das colunas. */
export const STAGE_ERROR_CODES = {
  notFound: 'STAGE_NOT_FOUND',
  forbidden: 'FORBIDDEN',
  notEmpty: 'STAGE_NOT_EMPTY',
  canonicalNotFound: 'CANONICAL_CODE_NOT_FOUND',
  codeInUse: 'CODE_ALREADY_EXISTS',
  lossProtected: 'LOSS_STAGE_PROTECTED',
} as const;

/**
 * Colunas do Kanban — board pessoal do vendedor e padrão da corporação.
 *
 * Modelo (ADR-005/006/010):
 * - `ownerId = null` → coluna **canônica**: o padrão da corporação, editável
 *   só pelo Administrador. O `canonicalCode` dela é o próprio `code`.
 * - `ownerId = <vendedor>` → coluna **pessoal**: o board que o vendedor
 *   organiza. O `canonicalCode` guarda a âncora na coluna do padrão.
 *
 * O `code` continua único por tenant (`@@unique([tenantId, code])`): o código da
 * coluna pessoal é **derivado** (`<code canônico>@<prefixo do userId>`), então
 * o seed continua funcionando sem índice parcial e duas colunas pessoais
 * nunca colidem.
 */
@Injectable()
export class StagesService {
  constructor(private readonly prisma: PrismaService) {}

  /** `GET /stages` — board pessoal do usuário + padrão da corporação. */
  async board(user: AuthUser): Promise<StagesBoard> {
    const [personal, pattern] = await Promise.all([
      this.ensurePersonalBoard(user),
      this.listPattern(user.tenantId),
    ]);

    return { personal, pattern };
  }

  /**
   * Garante que o vendedor tenha o seu board.
   *
   * Na primeira leitura, o padrão da corporação é **clonado** para colunas
   * pessoais (mesmo nome, cor e posição, ancoradas no código canônico) e os
   * cards que ainda estavam em colunas canônicas migram para a coluna pessoal
   * equivalente.
   *
   * O clone é preguiçoso de propósito: não depende do fluxo de ativação da
   * conta (que mora no módulo de auth) e cobre também quem já estava no time
   * antes da feature.
   */
  async ensurePersonalBoard(user: AuthUser): Promise<StageResponse[]> {
    const existentes = await this.personalStages(user);

    if (existentes.length > 0 || user.operationalRole !== 'VENDEDOR') {
      return existentes;
    }

    const pattern = await this.listPattern(user.tenantId);

    if (pattern.length === 0) {
      return [];
    }

    const criadas = await this.prisma.$transaction(async (tx) => {
      const clones: StageResponse[] = [];

      for (const stage of pattern) {
        const criado = await tx.stage.create({
          data: {
            tenantId: user.tenantId,
            name: stage.name,
            code: await this.deriveCode(user, stage.canonical_code ?? stage.code),
            position: stage.position,
            colorHex: stage.color_hex,
            isLostStage: stage.is_lost_stage,
            ownerId: user.userId,
            canonicalCode: stage.canonical_code,
          },
        });

        clones.push(toStageResponse(criado, true));
      }

      // Os cards que ainda estavam na coluna canônica migram para a clone.
      const porCodigo = new Map(
        clones.map((clone) => [clone.canonical_code, clone.id]),
      );

      for (const stage of pattern) {
        const destino = porCodigo.get(stage.canonical_code);

        if (!destino) continue;

        await tx.tenantLead.updateMany({
          where: { tenantId: user.tenantId, assignedUserId: user.userId, stageId: stage.id },
          data: { stageId: destino, version: { increment: 1 } },
        });
      }

      return clones;
    });

    return criadas.sort((a, b) => a.position - b.position);
  }

  /** `POST /stages` — o vendedor cria uma coluna no próprio board. */
  async create(user: AuthUser, dto: CreateStageDto): Promise<StageResponse> {
    await this.assertCanHavePersonalBoard(user);

    if (dto.canonical_code) {
      await this.assertCanonicalExists(user.tenantId, dto.canonical_code);
    }

    const pattern = await this.listPattern(user.tenantId);
    const proximaPosicao = pattern.length > 0 ? Math.max(...pattern.map((s) => s.position)) + 1 : 0;

    const criada = await this.prisma.stage.create({
      data: {
        tenantId: user.tenantId,
        name: dto.name,
        code: await this.deriveCode(user, dto.canonical_code ?? dto.name),
        position: dto.position ?? proximaPosicao,
        colorHex: dto.color_hex ?? '#4f46e5',
        isLostStage: false,
        ownerId: user.userId,
        canonicalCode: dto.canonical_code ?? null,
      },
    });

    return toStageResponse(criada, true);
  }

  /** `PATCH /stages/:id` — o vendedor edita a própria coluna. */
  async update(
    user: AuthUser,
    id: string,
    dto: UpdateStageDto,
  ): Promise<StageResponse> {
    const stage = await this.findStage(id, user.tenantId);

    if (stage.ownerId !== user.userId) {
      throw new BusinessException(
        403,
        STAGE_ERROR_CODES.forbidden,
        'Você só pode editar as colunas do seu próprio Kanban.',
      );
    }

    if (dto.canonical_code) {
      await this.assertCanonicalExists(user.tenantId, dto.canonical_code);
    }

    const atualizada = await this.prisma.stage.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.color_hex !== undefined ? { colorHex: dto.color_hex } : {}),
        ...(dto.position !== undefined ? { position: dto.position } : {}),
        ...(dto.canonical_code !== undefined
          ? { canonicalCode: dto.canonical_code || null }
          : {}),
      },
    });

    return toStageResponse(atualizada, true);
  }

  /**
   * `DELETE /stages/:id` — o vendedor exclui a própria coluna.
   *
   * Coluna com card é **recusada** (422): apagar a coluna sumiria o card do
   * funil sem o vendedor perceber onde ele foi parar.
   */
  async remove(user: AuthUser, id: string): Promise<{ deleted: true; id: string }> {
    const stage = await this.findStage(id, user.tenantId);

    if (stage.ownerId !== user.userId) {
      throw new BusinessException(
        403,
        STAGE_ERROR_CODES.forbidden,
        'Você só pode excluir as colunas do seu próprio Kanban.',
      );
    }

    const cards = await this.prisma.tenantLead.count({
      where: { tenantId: user.tenantId, stageId: id },
    });

    if (cards > 0) {
      throw new BusinessException(
        422,
        STAGE_ERROR_CODES.notEmpty,
        `Esta coluna ainda tem ${cards} ${cards === 1 ? 'card' : 'cards'}. Mova-os para outra coluna antes de excluir.`,
      );
    }

    await this.prisma.stage.delete({ where: { id } });

    return { deleted: true, id };
  }

  // ------------------------------------------------------------------ padrão

  /** `GET /stages/pattern` — colunas canônicas da corporação. */
  async listPattern(tenantId: string): Promise<StageResponse[]> {
    const stages = await this.prisma.stage.findMany({
      where: { tenantId, ownerId: null },
      orderBy: { position: 'asc' },
    });

    return stages.map((stage) => toStageResponse(stage, false));
  }

  /** `POST /stages/pattern` — o Administrador define uma coluna do padrão. */
  async createPattern(
    user: AuthUser,
    dto: CreatePatternStageDto,
  ): Promise<StageResponse> {
    await this.assertAdmin(user);
    await this.assertCodeFree(user.tenantId, dto.code);

    const pattern = await this.listPattern(user.tenantId);
    const proximaPosicao =
      pattern.length > 0 ? Math.max(...pattern.map((s) => s.position)) + 1 : 0;

    const criada = await this.prisma.stage.create({
      data: {
        tenantId: user.tenantId,
        name: dto.name,
        code: dto.code,
        position: dto.position ?? proximaPosicao,
        colorHex: dto.color_hex ?? '#4f46e5',
        isLostStage: dto.is_lost_stage ?? false,
        ownerId: null,
        canonicalCode: dto.code,
      },
    });

    return toStageResponse(criada, false);
  }

  /** `PATCH /stages/pattern/:id` — o Administrador edita o padrão. */
  async updatePattern(
    user: AuthUser,
    id: string,
    dto: UpdatePatternStageDto,
  ): Promise<StageResponse> {
    await this.assertAdmin(user);
    const stage = await this.findStage(id, user.tenantId);

    if (stage.ownerId !== null) {
      throw new BusinessException(
        403,
        STAGE_ERROR_CODES.forbidden,
        'Esta coluna é pessoal e não faz parte do padrão.',
      );
    }

    const atualizada = await this.prisma.stage.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.color_hex !== undefined ? { colorHex: dto.color_hex } : {}),
        ...(dto.position !== undefined ? { position: dto.position } : {}),
        ...(dto.is_lost_stage !== undefined ? { isLostStage: dto.is_lost_stage } : {}),
      },
    });

    return toStageResponse(atualizada, false);
  }

  /** `DELETE /stages/pattern/:id` — o Administrador exclui uma coluna do padrão. */
  async removePattern(
    user: AuthUser,
    id: string,
  ): Promise<{ deleted: true; id: string }> {
    await this.assertAdmin(user);
    const stage = await this.findStage(id, user.tenantId);

    if (stage.ownerId !== null) {
      throw new BusinessException(
        403,
        STAGE_ERROR_CODES.forbidden,
        'Esta coluna é pessoal e não faz parte do padrão.',
      );
    }

    if (stage.isLostStage) {
      throw new BusinessException(
        422,
        STAGE_ERROR_CODES.lossProtected,
        'A etapa de perda não pode ser excluída do padrão.',
      );
    }

    const cards = await this.prisma.tenantLead.count({
      where: { tenantId: user.tenantId, stageId: id },
    });

    if (cards > 0) {
      throw new BusinessException(
        422,
        STAGE_ERROR_CODES.notEmpty,
        `Esta coluna do padrão ainda tem ${cards} ${cards === 1 ? 'card' : 'cards'}.`,
      );
    }

    await this.prisma.stage.delete({ where: { id } });

    return { deleted: true, id };
  }

  // ------------------------------------------------------------------ interno

  /** Colunas pessoais do usuário. */
  async personalStages(user: AuthUser) {
    const stages = await this.prisma.stage.findMany({
      where: { tenantId: user.tenantId, ownerId: user.userId },
      orderBy: { position: 'asc' },
    });

    return stages.map((stage) => toStageResponse(stage, true));
  }

  private async findStage(id: string, tenantId: string) {
    const stage = await this.prisma.stage.findFirst({
      where: { id, tenantId },
    });

    if (!stage) {
      throw new BusinessException(
        404,
        STAGE_ERROR_CODES.notFound,
        'Coluna não encontrada nesta corporação.',
      );
    }

    return stage;
  }

  private async assertCanonicalExists(tenantId: string, code: string): Promise<void> {
    const existe = await this.prisma.stage.findFirst({
      where: { tenantId, ownerId: null, code },
      select: { id: true },
    });

    if (!existe) {
      throw new BusinessException(
        422,
        STAGE_ERROR_CODES.canonicalNotFound,
        `A coluna do padrão "${code}" não existe.`,
      );
    }
  }

  private async assertCodeFree(tenantId: string, code: string): Promise<void> {
    const existe = await this.prisma.stage.findFirst({
      where: { tenantId, code },
      select: { id: true },
    });

    if (existe) {
      throw new BusinessException(
        409,
        STAGE_ERROR_CODES.codeInUse,
        `Já existe uma coluna com o código "${code}" nesta corporação.`,
      );
    }
  }

  private async assertCanHavePersonalBoard(user: AuthUser): Promise<void> {
    if (user.operationalRole === 'VENDEDOR') {
      return;
    }

    throw new BusinessException(
      403,
      STAGE_ERROR_CODES.forbidden,
      'Somente o vendedor organiza o próprio Kanban. O padrão é do Administrador.',
    );
  }

  private async assertAdmin(user: AuthUser): Promise<void> {
    if (user.operationalRole === 'ADMIN') {
      return;
    }

    throw new BusinessException(
      403,
      STAGE_ERROR_CODES.forbidden,
      'Somente o Administrador define o padrão de colunas.',
    );
  }

  /**
   * Código único da coluna pessoal.
   *
   * Deriva do código canônico (ou do nome, quando não há âncora) mais um
   * prefixo do id do dono — é o que mantém `@@unique([tenantId, code])`
   * válido sem índice parcial (ADR-010).
   */
  private async deriveCode(
    user: AuthUser,
    base: string,
  ): Promise<string> {
    const prefixo = base
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 30);
    const sufixo = user.userId.replace(/-/g, '').slice(0, 12);
    const baseCodigo = `${prefixo || 'COLUNA'}@${sufixo}`;

    let codigo = baseCodigo;
    let contador = 2;

    // O laço tem teto: um `code` livre é garantido pelo sufixo do usuário, mas
    // laço infinito aqui travaria a requisição.
    while (contador <= 50) {
      const ocupada = await this.prisma.stage.findFirst({
        where: { tenantId: user.tenantId, code: codigo },
        select: { id: true },
      });

      if (!ocupada) {
        return codigo;
      }

      codigo = `${prefixo || 'COLUNA'}@${sufixo}-${contador}`;
      contador += 1;
    }

    throw new BusinessException(
      409,
      STAGE_ERROR_CODES.codeInUse,
      'Não foi possível gerar um código livre para a coluna. Tente outro nome.',
    );
  }
}

/** `Stage` do Prisma → coluna como a tela a exibe. */
function toStageResponse(
  stage: {
    id: string;
    name: string;
    code: string;
    canonicalCode: string | null;
    position: number;
    colorHex: string;
    isLostStage: boolean;
    ownerId: string | null;
  },
  isPersonal: boolean,
): StageResponse {
  return {
    id: stage.id,
    name: stage.name,
    code: stage.code,
    canonical_code: stage.canonicalCode,
    position: stage.position,
    color_hex: stage.colorHex,
    is_lost_stage: stage.isLostStage,
    is_personal: isPersonal,
    owner_id: stage.ownerId,
  };
}
