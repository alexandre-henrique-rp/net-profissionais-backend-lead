import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  CompanySize,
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
});
