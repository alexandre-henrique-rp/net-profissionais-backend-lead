-- AlterTable
ALTER TABLE "AgendaEvent" ADD COLUMN     "videoUrl" VARCHAR(500);

-- CreateTable
CREATE TABLE "AgendaEventParticipant" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgendaEventParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgendaEventParticipant_userId_idx" ON "AgendaEventParticipant"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AgendaEventParticipant_eventId_userId_key" ON "AgendaEventParticipant"("eventId", "userId");

-- AddForeignKey
ALTER TABLE "AgendaEventParticipant" ADD CONSTRAINT "AgendaEventParticipant_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "AgendaEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaEventParticipant" ADD CONSTRAINT "AgendaEventParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
