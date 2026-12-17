-- Marco S09 · ADR-011 — faturamento em parcelas (Q-075).
--
-- Cada negócio ganho tem N parcelas com NF, emissão, vencimento e valor.
-- "Vencida" é derivada (ASM-176). A autoria (createdBy/updatedBy) não tem
-- chave estrangeira: excluir o usuário não apaga a parcela.

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('EM_ABERTO', 'PAGA', 'CANCELADA');

-- CreateTable
CREATE TABLE "DealInvoice" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "tenantLeadId" UUID NOT NULL,
    "installment" INTEGER NOT NULL,
    "invoiceNumber" VARCHAR(40) NOT NULL,
    "issuedAt" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'EM_ABERTO',
    "paidAt" DATE,
    "paidAmount" DECIMAL(14,2),
    "cancelReason" TEXT,
    "notes" TEXT,
    "createdByUserId" UUID,
    "updatedByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DealInvoice_tenantLeadId_installment_idx" ON "DealInvoice"("tenantLeadId", "installment");

-- CreateIndex
CREATE INDEX "DealInvoice_tenantId_invoiceNumber_idx" ON "DealInvoice"("tenantId", "invoiceNumber");

-- AddForeignKey
ALTER TABLE "DealInvoice" ADD CONSTRAINT "DealInvoice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DealInvoice" ADD CONSTRAINT "DealInvoice_tenantLeadId_fkey" FOREIGN KEY ("tenantLeadId") REFERENCES "TenantLead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

