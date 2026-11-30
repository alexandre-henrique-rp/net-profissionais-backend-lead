-- AlterTable
ALTER TABLE "User" ADD COLUMN     "colorHex" VARCHAR(7);

-- CreateTable
CREATE TABLE "AgendaEvent" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "ownerUserId" UUID NOT NULL,
    "tenantLeadId" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgendaEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgendaEvent_tenantId_startsAt_idx" ON "AgendaEvent"("tenantId", "startsAt");

-- CreateIndex
CREATE INDEX "AgendaEvent_ownerUserId_startsAt_idx" ON "AgendaEvent"("ownerUserId", "startsAt");

-- CreateIndex
CREATE INDEX "AgendaEvent_tenantLeadId_idx" ON "AgendaEvent"("tenantLeadId");

-- AddForeignKey
ALTER TABLE "AgendaEvent" ADD CONSTRAINT "AgendaEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaEvent" ADD CONSTRAINT "AgendaEvent_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaEvent" ADD CONSTRAINT "AgendaEvent_tenantLeadId_fkey" FOREIGN KEY ("tenantLeadId") REFERENCES "TenantLead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

