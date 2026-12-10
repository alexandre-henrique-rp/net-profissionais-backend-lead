-- CreateTable
CREATE TABLE "AgendaEventSubtask" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgendaEventSubtask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgendaEventComment" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "userId" UUID,
    "authorName" TEXT NOT NULL,
    "content" VARCHAR(1000) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgendaEventComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgendaEventAttachment" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "userId" UUID,
    "authorName" TEXT NOT NULL,
    "fileName" VARCHAR(255) NOT NULL,
    "mimeType" VARCHAR(150) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "content" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgendaEventAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgendaEventSubtask_eventId_position_createdAt_idx" ON "AgendaEventSubtask"("eventId", "position", "createdAt");

-- CreateIndex
CREATE INDEX "AgendaEventComment_eventId_createdAt_idx" ON "AgendaEventComment"("eventId", "createdAt");

-- CreateIndex
CREATE INDEX "AgendaEventAttachment_eventId_createdAt_idx" ON "AgendaEventAttachment"("eventId", "createdAt");

-- AddForeignKey
ALTER TABLE "AgendaEventSubtask" ADD CONSTRAINT "AgendaEventSubtask_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "AgendaEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaEventComment" ADD CONSTRAINT "AgendaEventComment_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "AgendaEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaEventComment" ADD CONSTRAINT "AgendaEventComment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaEventAttachment" ADD CONSTRAINT "AgendaEventAttachment_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "AgendaEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaEventAttachment" ADD CONSTRAINT "AgendaEventAttachment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
