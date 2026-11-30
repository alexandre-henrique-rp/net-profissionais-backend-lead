-- Marco S07 · ADR-004 — exclusão de colaborador sem perder o histórico.
--
-- A nota da linha do tempo deixa de ser apagada em cascata quando o autor é
-- excluído: `userId` fica anulável (ON DELETE SET NULL) e o nome do autor é
-- congelado em `authorName` no momento da escrita.
-- `updatedAt` registra a edição da anotação (feature `vendedor-editar-anotacao`).

-- DropForeignKey
ALTER TABLE "LeadTimelineNote" DROP CONSTRAINT "LeadTimelineNote_userId_fkey";

-- AlterTable
ALTER TABLE "LeadTimelineNote" ADD COLUMN     "authorName" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3),
ALTER COLUMN "userId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "LeadTimelineNote" ADD CONSTRAINT "LeadTimelineNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill: congela o nome do autor das notas já escritas. Sem isso, a
-- exclusão de um colaborador apagaria o nome de quem escreveu o histórico.
UPDATE "LeadTimelineNote" n
SET "authorName" = u."name"
FROM "User" u
WHERE n."userId" = u."id" AND n."authorName" IS NULL;
