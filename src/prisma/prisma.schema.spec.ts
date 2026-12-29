import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  AgendaScope,
  CompanySize,
  InvoiceStatus,
  LeadSpecialDateType,
  LeadTemperature,
  LeadTimelineNoteType,
  OperationalRole,
  PersonType,
  TaskPriority,
  TenantLeadStatus,
  TenantSector,
  UserRole,
  UserStatus,
} from '../generated/prisma/enums.js';

const schemaPath = fileURLToPath(
  new URL('../../prisma/schema.prisma', import.meta.url),
);
const migrationsDir = fileURLToPath(
  new URL('../../prisma/migrations', import.meta.url),
);
const modelosGeradosDir = fileURLToPath(
  new URL('../generated/prisma/models', import.meta.url),
);

const schema = readFileSync(schemaPath, 'utf-8');

/**
 * Todas as migrations do projeto, em ordem de nome.
 *
 * O Marco S07 adiciona tabelas (`AgendaEvent`, `Notification`, `LeadTask`), então
 * a sincronia entre o schema e o banco é garantida pelo **conjunto** das
 * migrations — e não só pela inicial.
 */
const migrations = readdirSync(migrationsDir)
  .filter((entrada) => entrada !== 'migration_lock.toml')
  .sort()
  .map((pasta) =>
    readFileSync(`${migrationsDir}/${pasta}/migration.sql`, 'utf-8'),
  )
  .join('\n');

const MODELOS_MVP = [
  'Tenant',
  'User',
  'Stage',
  'Lead',
  'TenantLead',
  'LeadContact',
  'LeadSpecialDate',
  'LeadTimelineNote',
  // Marco S07 — agenda compartilhada e alertas em tempo real.
  'AgendaEvent',
  'AgendaEventParticipant',
  'AgendaEventSubtask',
  'AgendaEventComment',
  'AgendaEventAttachment',
  'Notification',
  'LeadTask',
  // Notificações push no aparelho (Web Push) — assinatura e rastro de entrega.
  'PushSubscription',
  'PushDelivery',
  // Preferência de notificação por pessoa num evento da agenda.
  'AgendaEventNotificationSetting',
  // Módulo Tarefas (Módulo 08) — etapa 1: só o modelo de dados.
  'TaskAccess',
  'TaskPage',
  'TaskPageMember',
  'TaskColumn',
  'Task',
  'TaskParticipant',
  'TaskSubtask',
  'TaskComment',
  'TaskView',
  'TaskReminder',
  'TaskLabel',
  'TaskLabelLink',
  'TaskAttachment',
  // Perfil Financeiro (ADR-011) — parcelas, metas e pagamento de comissão.
  'DealInvoice',
  'SalesGoal',
  'TeamSalesGoal',
  'CommissionPayout',
  // Avatar de perfil do usuário.
  'UserAvatar',
  // Visualizações detalhadas por comentário.
  'TaskCommentView',
  'AgendaEventCommentView',
];

/** As 12 tabelas do módulo Tarefas, na ordem em que a migration as cria. */
const MODELOS_TAREFAS = [
  'TaskAccess',
  'TaskPage',
  'TaskPageMember',
  'TaskColumn',
  'Task',
  'TaskParticipant',
  'TaskSubtask',
  'TaskComment',
  'TaskView',
  'TaskReminder',
  'TaskLabel',
  'TaskLabelLink',
  'TaskAttachment',
];

/** SQL de uma migration, pela pasta. */
const migrationDaPasta = (pasta: string): string =>
  readFileSync(`${migrationsDir}/${pasta}/migration.sql`, 'utf-8');

/** O SQL sem as linhas de comentário (`-- …`) e sem linhas vazias. */
const semComentarios = (sql: string): string =>
  sql
    .split('\n')
    .map((linha) => linha.trim())
    .filter((linha) => linha !== '' && !linha.startsWith('--'))
    .join('\n');

const blocoDoSchema = (nome: string): string => {
  const inicio = schema.indexOf(`model ${nome} {`);
  if (inicio === -1) return '';
  const fim = schema.indexOf('\n}', inicio);
  return schema.slice(inicio, fim);
};

describe('schema Prisma do MVP', () => {
  it('declara todos os modelos do MVP @spec:AC-004', () => {
    const declarados = [...schema.matchAll(/^model (\w+) \{/gm)].map(
      (match) => match[1],
    );

    expect(declarados.sort()).toEqual([...MODELOS_MVP].sort());
  });

  it('gera no cliente os enums de domínio com os valores esperados @spec:AC-004', () => {
    expect(UserRole).toEqual({ ADMIN: 'ADMIN', USUARIO: 'USUARIO' });
    expect(OperationalRole).toEqual({
      ADMIN: 'ADMIN',
      CAPTADOR: 'CAPTADOR',
      VENDEDOR: 'VENDEDOR',
      FINANCEIRO: 'FINANCEIRO',
    });
    expect(UserStatus).toEqual({
      ACTIVE: 'ACTIVE',
      PENDING: 'PENDING',
      BLOCKED: 'BLOCKED',
    });
    expect(PersonType).toEqual({ PJ: 'PJ', PF: 'PF' });
    expect(TenantLeadStatus).toEqual({
      AVAILABLE: 'AVAILABLE',
      CLAIMED: 'CLAIMED',
      RETURNED_TO_POOL: 'RETURNED_TO_POOL',
      LOST: 'LOST',
    });
    expect(TenantSector).toEqual({
      SOLAR: 'SOLAR',
      TECNOLOGIA: 'TECNOLOGIA',
      CONSTRUCAO: 'CONSTRUCAO',
      SERVICOS: 'SERVICOS',
      OUTROS: 'OUTROS',
      AGROPECUARIA: 'AGROPECUARIA',
      EXTRATIVISMO: 'EXTRATIVISMO',
      INDUSTRIA: 'INDUSTRIA',
      ENERGIA: 'ENERGIA',
      AGUA_RESIDUOS: 'AGUA_RESIDUOS',
      COMERCIO: 'COMERCIO',
      TRANSPORTE_LOGISTICA: 'TRANSPORTE_LOGISTICA',
      ALOJAMENTO_ALIMENTACAO: 'ALOJAMENTO_ALIMENTACAO',
      INFORMACAO_COMUNICACAO: 'INFORMACAO_COMUNICACAO',
      FINANCAS_SEGUROS: 'FINANCAS_SEGUROS',
      IMOBILIARIO: 'IMOBILIARIO',
      PROFISSIONAL_CIENTIFICO: 'PROFISSIONAL_CIENTIFICO',
      ADMINISTRATIVO: 'ADMINISTRATIVO',
      ADMINISTRACAO_PUBLICA: 'ADMINISTRACAO_PUBLICA',
      EDUCACAO: 'EDUCACAO',
      SAUDE_SOCIAL: 'SAUDE_SOCIAL',
      ARTES_LAZER: 'ARTES_LAZER',
      SERVICOS_DOMESTICOS: 'SERVICOS_DOMESTICOS',
      ORGANISMOS_INTERNACIONAIS: 'ORGANISMOS_INTERNACIONAIS',
    });
    expect(CompanySize).toEqual({ ME: 'ME', EPP: 'EPP', DEMAIS: 'DEMAIS' });
    expect(LeadTemperature).toEqual({
      QUENTE: 'QUENTE',
      MORNO: 'MORNO',
      FRIO: 'FRIO',
    });
    expect(LeadTimelineNoteType).toEqual({
      NOTE: 'NOTE',
      CALL: 'CALL',
      MEETING: 'MEETING',
      STATUS_CHANGE: 'STATUS_CHANGE',
    });
    expect(LeadSpecialDateType).toEqual({
      ANIVERSARIO_SOCIO: 'ANIVERSARIO_SOCIO',
      ANIVERSARIO_EMPRESA: 'ANIVERSARIO_EMPRESA',
    });
  });

  it('garante o token de webhook único por tenant @spec:AC-006', () => {
    expect(blocoDoSchema('Tenant')).toMatch(/webhookToken\s+String\s+@unique/);
  });

  it('impede duplicar a mesma oportunidade no mesmo tenant @spec:AC-006', () => {
    expect(blocoDoSchema('TenantLead')).toMatch(
      /@@unique\(\[tenantId, leadId\]\)/,
    );
  });

  it('mantém a versão de concorrência otimista com padrão 1 @spec:AC-006', () => {
    expect(blocoDoSchema('TenantLead')).toMatch(
      /version\s+Int\s+@default\(1\)/,
    );
  });

  it('indexa o e-mail por tenant e o documento do lead @spec:AC-006', () => {
    expect(blocoDoSchema('User')).toMatch(/@@unique\(\[tenantId, email\]\)/);
    // A identidade do cliente é global e única por documento: `@unique` cobre
    // a busca e é o que permite o `upsert` atômico do cadastro manual/webhook.
    expect(blocoDoSchema('Lead')).toMatch(/cnpj\s+String\?\s+@unique/);
    expect(blocoDoSchema('Lead')).toMatch(/cpf\s+String\?\s+@unique/);
  });

  it('gera as tabelas de todas as migrations @spec:AC-005', () => {
    const tabelas = [...migrations.matchAll(/^CREATE TABLE "([^"]+)"/gm)].map(
      (match) => match[1],
    );

    expect(tabelas.sort()).toEqual([...MODELOS_MVP].sort());
  });

  it('mantém o schema e as migrations em sincronia @spec:AC-005', () => {
    const tabelasDoSchema = [...schema.matchAll(/^model (\w+) \{/gm)].map(
      (match) => match[1],
    );
    const tabelasDasMigrations = [
      ...migrations.matchAll(/^CREATE TABLE "([^"]+)"/gm),
    ].map((match) => match[1]);

    expect(tabelasDoSchema.sort()).toEqual(tabelasDasMigrations.sort());
  });

  it('declara as 12 tabelas do módulo Tarefas e a prioridade da tarefa @spec:AC-357', () => {
    const declarados = [...schema.matchAll(/^model (\w+) \{/gm)].map(
      (match) => match[1],
    );

    for (const modelo of MODELOS_TAREFAS) {
      expect(declarados).toContain(modelo);
      // O arquivo gerado é a prova de que o cliente foi regenerado depois do schema.
      expect(existsSync(`${modelosGeradosDir}/${modelo}.ts`)).toBe(true);
    }

    expect(TaskPriority).toEqual({
      BAIXA: 'BAIXA',
      NORMAL: 'NORMAL',
      ALTA: 'ALTA',
      URGENTE: 'URGENTE',
    });
  });

  it('mantém as tabelas do módulo Tarefas em sincronia com as migrations @spec:AC-358', () => {
    const tabelasDoSchema = new Set(
      [...schema.matchAll(/^model (\w+) \{/gm)].map((match) => match[1]),
    );
    const tabelasDasMigrations = new Set(
      [...migrations.matchAll(/^CREATE TABLE "([^"]+)"/gm)].map(
        (match) => match[1],
      ),
    );

    for (const modelo of MODELOS_TAREFAS) {
      expect(tabelasDoSchema.has(modelo)).toBe(true);
      expect(tabelasDasMigrations.has(modelo)).toBe(true);
    }
    expect([...tabelasDoSchema].sort()).toEqual(
      [...tabelasDasMigrations].sort(),
    );
  });

  it('não deixa repetir acesso, membro, participante, visualização, etiqueta nem vínculo @spec:AC-359', () => {
    expect(blocoDoSchema('TaskAccess')).toMatch(
      /@@unique\(\[tenantId, userId\]\)/,
    );
    expect(blocoDoSchema('TaskPageMember')).toMatch(
      /@@unique\(\[pageId, userId\]\)/,
    );
    expect(blocoDoSchema('TaskParticipant')).toMatch(
      /@@unique\(\[taskId, userId\]\)/,
    );
    expect(blocoDoSchema('TaskView')).toMatch(/@@unique\(\[taskId, userId\]\)/);
    expect(blocoDoSchema('TaskLabel')).toMatch(/@@unique\(\[pageId, name\]\)/);
    expect(blocoDoSchema('TaskLabelLink')).toMatch(
      /@@unique\(\[taskId, labelId\]\)/,
    );
  });

  it('indexa o quadro, a agenda de tarefas e os lembretes @spec:AC-360', () => {
    const tarefa = blocoDoSchema('Task');
    expect(tarefa).toMatch(
      /@@index\(\[tenantId, pageId, columnId, position\]\)/,
    );
    expect(tarefa).toMatch(/@@index\(\[tenantId, assigneeId, dueAt\]\)/);
    expect(tarefa).toMatch(/@@index\(\[tenantId, dueAt\]\)/);
    expect(blocoDoSchema('TaskColumn')).toMatch(
      /@@index\(\[pageId, position\]\)/,
    );
    expect(blocoDoSchema('TaskSubtask')).toMatch(
      /@@index\(\[taskId, position, createdAt\]\)/,
    );
    expect(blocoDoSchema('TaskComment')).toMatch(
      /@@index\(\[taskId, createdAt\]\)/,
    );
    expect(blocoDoSchema('TaskReminder')).toMatch(
      /@@index\(\[remindAt, sentAt\]\)/,
    );
    expect(blocoDoSchema('TaskParticipant')).toMatch(/@@index\(\[userId\]\)/);
    expect(blocoDoSchema('TaskView')).toMatch(/@@index\(\[userId\]\)/);
  });

  it('recusa excluir coluna com tarefa e preserva o histórico de quem criou @spec:AC-361', () => {
    const tarefa = blocoDoSchema('Task');
    expect(tarefa).toMatch(
      /column\s+TaskColumn\s+@relation\(fields: \[columnId\], references: \[id\], onDelete: Restrict\)/,
    );
    expect(tarefa).toMatch(
      /page\s+TaskPage\s+@relation\(fields: \[pageId\], references: \[id\], onDelete: Cascade\)/,
    );
    expect(tarefa).toMatch(
      /assignee\s+User\?\s+@relation\("TaskAssignee", fields: \[assigneeId\], references: \[id\], onDelete: SetNull\)/,
    );
    expect(tarefa).toMatch(
      /createdBy\s+User\?\s+@relation\("TaskCreatedBy", fields: \[createdById\], references: \[id\], onDelete: SetNull\)/,
    );
    expect(tarefa).toMatch(
      /tenantLead\s+TenantLead\?\s+@relation\(fields: \[tenantLeadId\], references: \[id\], onDelete: SetNull\)/,
    );

    expect(blocoDoSchema('TaskPage')).toMatch(
      /createdBy\s+User\?\s+@relation\("TaskPageCreatedBy", fields: \[createdById\], references: \[id\], onDelete: SetNull\)/,
    );
    expect(blocoDoSchema('TaskAccess')).toMatch(
      /grantedBy\s+User\?\s+@relation\("TaskAccessGrantedBy", fields: \[grantedById\], references: \[id\], onDelete: SetNull\)/,
    );
    expect(blocoDoSchema('TaskComment')).toMatch(
      /user\s+User\?\s+@relation\(fields: \[userId\], references: \[id\], onDelete: SetNull\)/,
    );

    for (const modelo of ['TaskPageMember', 'TaskColumn', 'TaskLabel']) {
      expect(blocoDoSchema(modelo)).toMatch(
        /page\s+TaskPage\s+@relation\(fields: \[pageId\], references: \[id\], onDelete: Cascade\)/,
      );
    }
    for (const modelo of [
      'TaskParticipant',
      'TaskSubtask',
      'TaskComment',
      'TaskView',
      'TaskReminder',
      'TaskLabelLink',
    ]) {
      expect(blocoDoSchema(modelo)).toMatch(
        /task\s+Task\s+@relation\(fields: \[taskId\], references: \[id\], onDelete: Cascade\)/,
      );
    }
  });

  it('declara a preferência de notificação da agenda e a flag do cliente @spec:AC-393', () => {
    const declarados = [...schema.matchAll(/^model (\w+) \{/gm)].map(
      (match) => match[1],
    );

    expect(declarados).toContain('AgendaEventNotificationSetting');

    const preferencia = blocoDoSchema('AgendaEventNotificationSetting');

    expect(preferencia).toMatch(/@@unique\(\[eventId, userId\]\)/);
    expect(preferencia).toMatch(/enabled\s+Boolean\s+@default\(true\)/);
    expect(preferencia).toMatch(
      /event\s+AgendaEvent\s+@relation\(fields: \[eventId\], references: \[id\], onDelete: Cascade\)/,
    );
    expect(preferencia).toMatch(
      /user\s+User\s+@relation\(fields: \[userId\], references: \[id\], onDelete: Cascade\)/,
    );

    expect(blocoDoSchema('AgendaEvent')).toMatch(
      /notifyClient\s+Boolean\s+@default\(true\)/,
    );

    // A tabela e a coluna também estão nas migrations.
    expect(migrations).toMatch(/CREATE TABLE "AgendaEventNotificationSetting"/);
    expect(migrations).toMatch(
      /ADD COLUMN\s+"notifyClient" BOOLEAN NOT NULL DEFAULT true/,
    );
  });

  it('cria pg_trgm e os índices GIN das colunas buscadas @spec:AC-419', () => {
    expect(migrations).toMatch(/CREATE EXTENSION IF NOT EXISTS pg_trgm/);

    const indices = [
      ['Lead', 'companyName'],
      ['Lead', 'tradeName'],
      ['LeadContact', 'name'],
      ['LeadContact', 'email'],
      ['LeadContact', 'phone'],
      ['AgendaEvent', 'title'],
      ['Task', 'title'],
    ] as const;

    for (const [modelo, coluna] of indices) {
      const nome = `${modelo}_${coluna}_trgm_idx`;

      expect(blocoDoSchema(modelo)).toMatch(
        new RegExp(
          `@@index\\(\\[${coluna}\\(ops: raw\\("gin_trgm_ops"\\)\\)\\], type: Gin, name: "${nome}"\\)`,
        ),
      );
      expect(migrations).toContain(
        `CREATE INDEX "${nome}" ON "${modelo}" USING GIN ("${coluna}" gin_trgm_ops);`,
      );
    }
  });

  it('cria o carimbo de exclusão lógica nas tabelas do núcleo @spec:AC-428', () => {
    const modelos = ['Task', 'TaskColumn', 'TaskPage', 'AgendaEvent'];

    for (const modelo of modelos) {
      expect(blocoDoSchema(modelo)).toMatch(/deletedAt\s+DateTime\?/);
      expect(blocoDoSchema(modelo)).toMatch(/@@index\(\[deletedAt\]\)/);
      expect(migrations).toContain(
        `ALTER TABLE "${modelo}" ADD COLUMN     "deletedAt" TIMESTAMP(3);`,
      );
      expect(migrations).toContain(
        `CREATE INDEX "${modelo}_deletedAt_idx" ON "${modelo}"("deletedAt");`,
      );
    }
  });

  it('declara TaskAttachment com índice por tarefa e cascata adequada', () => {
    const anexo = blocoDoSchema('TaskAttachment');
    expect(anexo).toMatch(/@@index\(\[taskId, createdAt\]\)/);
    expect(anexo).toMatch(
      /task\s+Task\s+@relation\(fields: \[taskId\], references: \[id\], onDelete: Cascade\)/,
    );
    expect(anexo).toMatch(
      /user\s+User\?\s+@relation\(fields: \[userId\], references: \[id\], onDelete: SetNull\)/,
    );
  });

  it('prepara o banco para o perfil Financeiro nas 6 migrations @spec:AC-468', () => {
    expect(OperationalRole).toHaveProperty('FINANCEIRO', 'FINANCEIRO');

    // O valor novo do enum vai sozinho: o Postgres não usa o valor na mesma transação.
    expect(
      semComentarios(
        migrationDaPasta('202612170001_operational_role_financeiro'),
      ),
    ).toBe(`ALTER TYPE "OperationalRole" ADD VALUE 'FINANCEIRO';`);

    const wonAt = migrationDaPasta('202612170002_tenant_lead_won_at');
    expect(blocoDoSchema('TenantLead')).toMatch(/wonAt\s+DateTime\?/);
    expect(blocoDoSchema('TenantLead')).toMatch(
      /@@index\(\[tenantId, wonAt\]\)/,
    );
    expect(wonAt).toContain(
      'ALTER TABLE "TenantLead" ADD COLUMN     "wonAt" TIMESTAMP(3);',
    );
    expect(wonAt).toContain(
      'CREATE INDEX "TenantLead_tenantId_wonAt_idx" ON "TenantLead"("tenantId", "wonAt");',
    );
    // Backfill (ASM-178): os leads já ganhos recebem `updatedAt` como data do ganho.
    expect(wonAt).toMatch(
      /UPDATE "TenantLead" AS tl SET "wonAt" = tl\."updatedAt"[\s\S]*'6_fechado_ganho'/,
    );

    expect(InvoiceStatus).toEqual({
      EM_ABERTO: 'EM_ABERTO',
      PAGA: 'PAGA',
      CANCELADA: 'CANCELADA',
    });
    const parcela = blocoDoSchema('DealInvoice');
    expect(parcela).toMatch(/@@index\(\[tenantLeadId, installment\]\)/);
    expect(parcela).toMatch(/@@index\(\[tenantId, invoiceNumber\]\)/);
    expect(parcela).toMatch(
      /tenantLead\s+TenantLead\s+@relation\(fields: \[tenantLeadId\], references: \[id\], onDelete: Cascade\)/,
    );
    expect(migrationDaPasta('202612170003_deal_invoice')).toMatch(
      /CREATE TABLE "DealInvoice"/,
    );

    expect(blocoDoSchema('Tenant')).toMatch(
      /defaultCommissionRate\s+Decimal\s+@default\(0\) @db\.Decimal\(5, 2\)/,
    );
    expect(blocoDoSchema('User')).toMatch(
      /commissionRate\s+Decimal\?\s+@db\.Decimal\(5, 2\)/,
    );
    const percentuais = migrationDaPasta('202612170004_commission_rates');
    expect(percentuais).toContain(
      '"defaultCommissionRate" DECIMAL(5,2) NOT NULL DEFAULT 0',
    );
    expect(percentuais).toContain('"commissionRate" DECIMAL(5,2)');

    expect(blocoDoSchema('SalesGoal')).toMatch(
      /@@unique\(\[tenantId, userId, month\]\)/,
    );
    expect(blocoDoSchema('TeamSalesGoal')).toMatch(
      /@@unique\(\[tenantId, month\]\)/,
    );
    const metas = migrationDaPasta('202612170005_sales_goals');
    expect(metas).toMatch(/CREATE TABLE "SalesGoal"/);
    expect(metas).toMatch(/CREATE TABLE "TeamSalesGoal"/);

    expect(blocoDoSchema('CommissionPayout')).toMatch(
      /@@unique\(\[tenantId, userId, month\]\)/,
    );
    expect(migrationDaPasta('202612170006_commission_payout')).toMatch(
      /CREATE UNIQUE INDEX "CommissionPayout_tenantId_userId_month_key"/,
    );

    // O arquivo gerado é a prova de que o cliente foi regenerado depois do schema.
    for (const modelo of [
      'DealInvoice',
      'SalesGoal',
      'TeamSalesGoal',
      'CommissionPayout',
    ]) {
      expect(existsSync(`${modelosGeradosDir}/${modelo}.ts`)).toBe(true);
    }
  });

  it('excluir o vendedor não apaga o pagamento de comissão nem as metas dele @spec:AC-492', () => {
    for (const modelo of ['CommissionPayout', 'SalesGoal']) {
      // Sem relação com User: nenhuma cascata parte da exclusão do usuário.
      expect(blocoDoSchema(modelo)).not.toMatch(/\bUser\b\s+@relation/);
    }
    expect(blocoDoSchema('CommissionPayout')).toMatch(/userName\s+String\b/);
    expect(blocoDoSchema('User')).not.toMatch(/CommissionPayout\[\]|SalesGoal\[\]/);

    const metas = migrationDaPasta('202612170005_sales_goals');
    const pagamento = migrationDaPasta('202612170006_commission_payout');
    expect(metas).not.toContain('SalesGoal_userId_fkey');
    expect(pagamento).not.toContain('CommissionPayout_userId_fkey');
    expect(pagamento).toContain('"userName" TEXT NOT NULL');
    // A exclusão da corporação continua levando tudo junto.
    expect(metas).toContain('"SalesGoal_tenantId_fkey"');
    expect(pagamento).toContain('"CommissionPayout_tenantId_fkey"');
  });

  it('declara o escopo da agenda (GENERAL/PERSONAL) no schema e na migration 202612180001', () => {
    expect(AgendaScope).toEqual({
      GENERAL: 'GENERAL',
      PERSONAL: 'PERSONAL',
    });

    const blocoAgenda = blocoDoSchema('AgendaEvent');
    expect(blocoAgenda).toMatch(/scope\s+AgendaScope\s+@default\(GENERAL\)/);
    expect(blocoAgenda).toMatch(
      /@@index\(\[tenantId, scope, ownerUserId, startsAt\]\)/,
    );

    const migEscopo = migrationDaPasta('202612180001_agenda_event_scope');
    expect(migEscopo).toContain(
      `CREATE TYPE "AgendaScope" AS ENUM ('GENERAL', 'PERSONAL');`,
    );
    expect(migEscopo).toContain(
      `ALTER TABLE "AgendaEvent" ADD COLUMN "scope" "AgendaScope" NOT NULL DEFAULT 'GENERAL';`,
    );
    expect(migEscopo).toContain(
      `CREATE INDEX "AgendaEvent_tenantId_scope_ownerUserId_startsAt_idx"`,
    );
  });
});
