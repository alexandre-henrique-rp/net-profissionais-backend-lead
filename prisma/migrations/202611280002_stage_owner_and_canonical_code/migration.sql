-- Marco S07 · ADR-005/006/010 — Kanban pessoal por vendedor.
--
-- `ownerId` = NULL marca a coluna canônica (o padrão da corporação); preenchido
-- marca a coluna pessoal do vendedor. `canonicalCode` guarda a âncora da coluna
-- pessoal na coluna canônica — é o que permite ao Administrador continuar lendo
-- o funil consolidado por etapa.
--
-- O `@@unique([tenantId, code])` **continua**: o code da coluna pessoal é
-- derivado (`<code canônico>@<prefixo do userId>`), então o `upsert` do seed
-- continua funcionando sem índice parcial (ADR-010).

-- AlterTable
ALTER TABLE "Stage" ADD COLUMN     "canonicalCode" VARCHAR(50),
ADD COLUMN     "ownerId" UUID;

-- CreateIndex
CREATE INDEX "Stage_tenantId_ownerId_position_idx" ON "Stage"("tenantId", "ownerId", "position");

-- AddForeignKey
ALTER TABLE "Stage" ADD CONSTRAINT "Stage_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill: as colunas existentes são as canônicas do padrão.
UPDATE "Stage" SET "canonicalCode" = "code" WHERE "ownerId" IS NULL;
