-- Marco S09 · ADR-011 — metas do vendedor e do time (Q-077).
--
-- As duas metas são mensais: `month` guarda o 1º dia do mês e é único por
-- vendedor (SalesGoal) ou por corporação (TeamSalesGoal). `SalesGoal.userId`
-- não tem chave estrangeira: excluir o vendedor não apaga o histórico de metas
-- (ASM-191).

-- CreateTable
CREATE TABLE "SalesGoal" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "month" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesGoal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamSalesGoal" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "month" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeamSalesGoal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SalesGoal_tenantId_userId_month_key" ON "SalesGoal"("tenantId", "userId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "TeamSalesGoal_tenantId_month_key" ON "TeamSalesGoal"("tenantId", "month");

-- AddForeignKey
ALTER TABLE "SalesGoal" ADD CONSTRAINT "SalesGoal_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamSalesGoal" ADD CONSTRAINT "TeamSalesGoal_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

