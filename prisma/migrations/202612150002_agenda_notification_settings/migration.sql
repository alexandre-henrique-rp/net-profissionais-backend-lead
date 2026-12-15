-- AlterTable
ALTER TABLE "AgendaEvent" ADD COLUMN     "notifyClient" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "AgendaEventNotificationSetting" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgendaEventNotificationSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgendaEventNotificationSetting_userId_idx" ON "AgendaEventNotificationSetting"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AgendaEventNotificationSetting_eventId_userId_key" ON "AgendaEventNotificationSetting"("eventId", "userId");

-- AddForeignKey
ALTER TABLE "AgendaEventNotificationSetting" ADD CONSTRAINT "AgendaEventNotificationSetting_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "AgendaEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaEventNotificationSetting" ADD CONSTRAINT "AgendaEventNotificationSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

