-- Marco S09 · ADR-011 — data do ganho do negócio.
--
-- `wonAt` marca quando o negócio entrou em Ganho (etapa canônica
-- `6_fechado_ganho` ou coluna pessoal ancorada nela por `canonicalCode`).
-- O backfill (ASM-178) usa `updatedAt` como data do ganho dos leads que já
-- estão em Ganho e fora da perda.

-- AlterTable
ALTER TABLE "TenantLead" ADD COLUMN     "wonAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "TenantLead_tenantId_wonAt_idx" ON "TenantLead"("tenantId", "wonAt");


-- Backfill (ASM-178)
UPDATE "TenantLead" AS tl SET "wonAt" = tl."updatedAt" FROM "Stage" AS s WHERE tl."stageId" = s."id" AND tl."status" <> 'LOST' AND s."isLostStage" = false AND ((s."ownerId" IS NULL AND s."code" = '6_fechado_ganho') OR (s."ownerId" IS NOT NULL AND s."canonicalCode" = '6_fechado_ganho'));
