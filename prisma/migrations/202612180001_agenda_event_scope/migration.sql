-- CreateEnum
CREATE TYPE "AgendaScope" AS ENUM ('GENERAL', 'PERSONAL');

-- AlterTable
ALTER TABLE "AgendaEvent" ADD COLUMN "scope" "AgendaScope" NOT NULL DEFAULT 'GENERAL';

-- CreateIndex
CREATE INDEX "AgendaEvent_tenantId_scope_ownerUserId_startsAt_idx" ON "AgendaEvent"("tenantId", "scope", "ownerUserId", "startsAt");
