-- Marco S09 · ADR-011 — pagamento da comissão do mês (Q-078).
--
-- Um registro por vendedor e mês. Base, percentual e valor ficam congelados
-- (ASM-189); "Desfazer" apaga o registro. `userId` e `paidByUserId` não têm
-- chave estrangeira e o nome do vendedor fica congelado em `userName`:
-- excluir o vendedor ou quem pagou não apaga o pagamento (ASM-191).

-- CreateTable
CREATE TABLE "CommissionPayout" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "userName" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "baseAmount" DECIMAL(14,2) NOT NULL,
    "rate" DECIMAL(5,2) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "paidAt" DATE NOT NULL,
    "paidByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommissionPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CommissionPayout_tenantId_userId_month_key" ON "CommissionPayout"("tenantId", "userId", "month");

-- AddForeignKey
ALTER TABLE "CommissionPayout" ADD CONSTRAINT "CommissionPayout_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

