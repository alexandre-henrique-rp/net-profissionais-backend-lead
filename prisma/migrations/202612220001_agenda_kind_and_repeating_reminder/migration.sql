-- CreateEnum
CREATE TYPE "AgendaKind" AS ENUM ('EVENTO', 'CONTATO', 'SUPORTE', 'LEMBRETE');

-- AlterTable
ALTER TABLE "AgendaEvent" ADD COLUMN "kind" "AgendaKind" NOT NULL DEFAULT 'EVENTO';
ALTER TABLE "AgendaEvent" ADD COLUMN "reminderIntervalMinutes" INTEGER;
ALTER TABLE "AgendaEvent" ADD COLUMN "nextReminderAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "AgendaEvent_nextReminderAt_idx" ON "AgendaEvent"("nextReminderAt");
