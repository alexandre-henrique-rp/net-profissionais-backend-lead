-- CreateTable
CREATE TABLE "AgendaEventCommentView" (
    "id" UUID NOT NULL,
    "commentId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "viewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgendaEventCommentView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskCommentView" (
    "id" UUID NOT NULL,
    "commentId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "viewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskCommentView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgendaEventCommentView_userId_idx" ON "AgendaEventCommentView"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AgendaEventCommentView_commentId_userId_key" ON "AgendaEventCommentView"("commentId", "userId");

-- CreateIndex
CREATE INDEX "TaskCommentView_userId_idx" ON "TaskCommentView"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "TaskCommentView_commentId_userId_key" ON "TaskCommentView"("commentId", "userId");

-- AddForeignKey
ALTER TABLE "AgendaEventCommentView" ADD CONSTRAINT "AgendaEventCommentView_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "AgendaEventComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaEventCommentView" ADD CONSTRAINT "AgendaEventCommentView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskCommentView" ADD CONSTRAINT "TaskCommentView_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "TaskComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskCommentView" ADD CONSTRAINT "TaskCommentView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
