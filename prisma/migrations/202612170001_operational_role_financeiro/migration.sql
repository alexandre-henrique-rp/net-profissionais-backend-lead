-- Marco S09 · ADR-011 — perfil Financeiro.
--
-- O valor novo do enum fica sozinho nesta migration: o Postgres não deixa usar
-- um valor recém-criado de enum dentro da mesma transação que o criou.

-- AlterEnum
ALTER TYPE "OperationalRole" ADD VALUE 'FINANCEIRO';

