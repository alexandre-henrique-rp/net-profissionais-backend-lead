-- Marco S09 · ADR-011 — percentuais de comissão (ASM-174).
--
-- O percentual do vendedor (`User.commissionRate`) vale quando preenchido;
-- senão vale o padrão da corporação (`Tenant.defaultCommissionRate`), que
-- começa em 0% para a empresa se adequar.

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "defaultCommissionRate" DECIMAL(5,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "commissionRate" DECIMAL(5,2);

