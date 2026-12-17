import type { Prisma } from '../generated/prisma/client.js';

/**
 * Regra de "negócio ganho" do perfil Financeiro (ADR-011, ASM-184).
 *
 * Diferente do dashboard (`dashboard/stages.ts`), aqui **não** há fallback por
 * fragmento de código nem pela última etapa: só vale a etapa canônica
 * `6_fechado_ganho` ou a coluna pessoal ancorada nela por `canonicalCode`,
 * fora da perda. Negócio ganho exige também a data do ganho (`wonAt`).
 */
export const WON_STAGE_CODE = '6_fechado_ganho';

/** Campos da etapa que decidem se ela é a de ganho. */
export interface WonStageFields {
  code: string;
  isLostStage: boolean;
  ownerId?: string | null;
  canonicalCode?: string | null;
}

/** Campos do negócio que decidem se ele é um negócio ganho. */
export interface WonDealFields {
  wonAt?: Date | null;
  status?: string;
  stage: WonStageFields;
}

/** A etapa é a de ganho (canônica ou pessoal ancorada nela)? */
export function isWonStage(stage: WonStageFields): boolean {
  if (stage.isLostStage) return false;
  // `== null` trata `undefined` (select sem `ownerId`) como coluna canônica.
  return stage.ownerId == null
    ? stage.code === WON_STAGE_CODE
    : stage.canonicalCode === WON_STAGE_CODE;
}

/** O negócio está em Ganho, fora da perda e com a data do ganho gravada? */
export function isWonDeal(row: WonDealFields): boolean {
  return row.wonAt != null && row.status !== 'LOST' && isWonStage(row.stage);
}

/** `where` Prisma da etapa de ganho. */
export function wonStageWhere(): Prisma.StageWhereInput {
  return {
    isLostStage: false,
    OR: [
      { ownerId: null, code: WON_STAGE_CODE },
      { ownerId: { not: null }, canonicalCode: WON_STAGE_CODE },
    ],
  };
}

/** Condições Prisma de negócio ganho, sem o tenant (para compor com outros filtros). */
export function wonDealConditions(): Prisma.TenantLeadWhereInput {
  return {
    wonAt: { not: null },
    status: { not: 'LOST' },
    stage: wonStageWhere(),
  };
}

/** `where` Prisma dos negócios ganhos do tenant. */
export function wonDealWhere(tenantId: string): Prisma.TenantLeadWhereInput {
  return { tenantId, ...wonDealConditions() };
}
