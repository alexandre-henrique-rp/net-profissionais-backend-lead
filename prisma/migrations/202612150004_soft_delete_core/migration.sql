-- Exclusão lógica do núcleo (tarefa, coluna, página e evento da agenda).
--
-- O `DELETE` passa a carimbar `deletedAt` em vez de apagar, para que o
-- "Desfazer" devolva o item exatamente como estava. A limpeza diária apaga de
-- vez o que passou de 30 dias.
--
-- O índice por `deletedAt` serve às duas pontas: as leituras filtram
-- `deletedAt IS NULL` e a limpeza varre o que está carimbado.

-- AlterTable
ALTER TABLE "TaskPage" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "TaskColumn" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AgendaEvent" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "TaskPage_deletedAt_idx" ON "TaskPage"("deletedAt");

-- CreateIndex
CREATE INDEX "TaskColumn_deletedAt_idx" ON "TaskColumn"("deletedAt");

-- CreateIndex
CREATE INDEX "Task_deletedAt_idx" ON "Task"("deletedAt");

-- CreateIndex
CREATE INDEX "AgendaEvent_deletedAt_idx" ON "AgendaEvent"("deletedAt");
