-- CreateEnum
CREATE TYPE "AgendaPriority" AS ENUM ('NORMAL', 'ATENCAO', 'URGENTE');

-- AlterTable
ALTER TABLE "AgendaEvent" ADD COLUMN     "priority" "AgendaPriority" NOT NULL DEFAULT 'NORMAL';
