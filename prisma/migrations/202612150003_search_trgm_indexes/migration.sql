-- Busca geral (plano §6.4).
--
-- `contains` vira `ILIKE '%termo%'`, que não usa índice btree. Com `pg_trgm` o
-- Postgres passa a usar índice GIN nas colunas procuradas pela busca geral, pelo
-- Pool, pela exportação e pelo funil.
--
-- A extensão exige privilégio de CREATE no banco. Sem ele, a migration falha e
-- vale o plano B do plano: limite por grupo, escape dos curingas e mínimo de
-- dois caracteres (o código não depende do índice para estar correto).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX "Lead_companyName_trgm_idx" ON "Lead" USING GIN ("companyName" gin_trgm_ops);
CREATE INDEX "Lead_tradeName_trgm_idx" ON "Lead" USING GIN ("tradeName" gin_trgm_ops);
CREATE INDEX "LeadContact_name_trgm_idx" ON "LeadContact" USING GIN ("name" gin_trgm_ops);
CREATE INDEX "LeadContact_email_trgm_idx" ON "LeadContact" USING GIN ("email" gin_trgm_ops);
CREATE INDEX "LeadContact_phone_trgm_idx" ON "LeadContact" USING GIN ("phone" gin_trgm_ops);
CREATE INDEX "AgendaEvent_title_trgm_idx" ON "AgendaEvent" USING GIN ("title" gin_trgm_ops);
CREATE INDEX "Task_title_trgm_idx" ON "Task" USING GIN ("title" gin_trgm_ops);
