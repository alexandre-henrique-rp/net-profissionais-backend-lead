import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  MAX_TASK_IMPORT_BYTES,
  TaskImportService,
  type UploadedTaskCsv,
} from './task-import.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const ANA_ID = '33333333-3333-4333-8333-333333333333';
const CARLA_ID = '44444444-4444-4444-8444-444444444444';

/** Mesma ordem do cabeçalho do export do sistema antigo. */
const COLUNAS_EXPORT = [
  'Project',
  'Tasklist',
  'Task',
  'Assigned To',
  'Followers',
  'Creation Date',
  'Completion Date',
  'Due Date',
  'Status',
  'Checklist',
  'Comments',
] as const;

type CampoExport = (typeof COLUNAS_EXPORT)[number];

const admin: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-admin',
  role: 'ADMIN',
  operationalRole: 'ADMIN',
};

const vendedor: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-vendedor',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

/** Escapa o valor para célula CSV quando ele contém vírgula, aspa ou quebra. */
function celula(valor: string): string {
  return /[",\n]/.test(valor) ? `"${valor.replace(/"/g, '""')}"` : valor;
}

/** Linha de dados posicionada por nome de coluna — sem conta de vírgula. */
function linha(valores: Partial<Record<CampoExport, string>>): string {
  return COLUNAS_EXPORT.map((coluna) => celula(valores[coluna] ?? '')).join(
    ',',
  );
}

function arquivo(
  linhas: string[],
  nome = 'export-projects.csv',
): UploadedTaskCsv {
  const conteudo = [COLUNAS_EXPORT.join(','), ...linhas].join('\n');

  return {
    originalname: nome,
    mimetype: 'text/csv',
    size: Buffer.byteLength(conteudo),
    buffer: Buffer.from(conteudo),
  };
}

/** Arquivo cru, para testar arquivo com o cabeçalho errado. */
function cru(conteudo: string, nome = 'export.csv'): UploadedTaskCsv {
  return {
    originalname: nome,
    mimetype: 'text/csv',
    size: Buffer.byteLength(conteudo),
    buffer: Buffer.from(conteudo),
  };
}

/** Extrai o erro de negócio lançado (ou falha se nada foi lançado). */
async function catchBusinessError(
  promise: Promise<unknown>,
): Promise<BusinessException> {
  const resultado = await promise.then(
    () => undefined,
    (error: unknown) => error,
  );

  expect(resultado).toBeInstanceOf(BusinessException);

  return resultado as BusinessException;
}

interface Gravacao {
  tarefas: Record<string, unknown>[];
  colunas: Record<string, unknown>[];
  subtasks: Record<string, unknown>[];
  comentarios: Record<string, unknown>[];
  participants: Record<string, unknown>[];
  paginas: Record<string, unknown>[];
}

describe('TaskImportService', () => {
  let gravacao: Gravacao;
  let tx: {
    taskPage: { create: ReturnType<typeof vi.fn> };
    taskPageMember: { create: ReturnType<typeof vi.fn> };
    taskColumn: { create: ReturnType<typeof vi.fn> };
    task: { create: ReturnType<typeof vi.fn> };
    taskParticipant: { createMany: ReturnType<typeof vi.fn> };
    taskSubtask: { create: ReturnType<typeof vi.fn> };
    taskComment: { create: ReturnType<typeof vi.fn> };
  };
  let prisma: {
    user: {
      findMany: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
    };
    taskPage: { aggregate: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let realtime: { emit: ReturnType<typeof vi.fn> };
  let service: TaskImportService;
  let seq: number;

  beforeEach(() => {
    seq = 0;
    gravacao = {
      tarefas: [],
      colunas: [],
      subtasks: [],
      comentarios: [],
      participants: [],
      paginas: [],
    };

    tx = {
      taskPage: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const pagina = { id: 'pagina-1', ...data };
          gravacao.paginas.push(pagina);
          return pagina;
        }),
      },
      taskPageMember: { create: vi.fn(async () => ({})) },
      taskColumn: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const coluna = { id: `coluna-${data.name}`, ...data };
          gravacao.colunas.push(coluna);
          return coluna;
        }),
      },
      task: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          seq += 1;
          const tarefa = { id: `tarefa-${seq}`, ...data };
          gravacao.tarefas.push(tarefa);
          return tarefa;
        }),
      },
      taskParticipant: {
        createMany: vi.fn(
          async ({ data }: { data: Record<string, unknown>[] }) => {
            gravacao.participants.push(...data);
            return { count: data.length };
          },
        ),
      },
      taskSubtask: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          gravacao.subtasks.push(data);
          return data;
        }),
      },
      taskComment: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          gravacao.comentarios.push(data);
          return data;
        }),
      },
    };

    prisma = {
      user: {
        findMany: vi.fn(async () => [
          { id: USER_ID, email: 'admin@net.com', name: 'Carlos Admin' },
          { id: ANA_ID, email: 'ana@net.com', name: 'Ana Vendedora' },
          { id: CARLA_ID, email: 'carla@net.com', name: 'Carla Capto' },
        ]),
        findUnique: vi.fn(async () => ({ name: 'Carlos Admin' })),
      },
      taskPage: {
        aggregate: vi.fn(async () => ({ _max: { position: 4 } })),
      },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn(tx),
      ),
    };

    realtime = { emit: vi.fn() };
    service = new TaskImportService(
      prisma as unknown as PrismaService,
      realtime as never,
    );
  });

  it('@spec:AC-436 o CSV vira página, colunas na ordem e uma tarefa por linha', async () => {
    const resumo = await service.import(
      admin,
      arquivo([
        linha({ Project: '01b-Congelados', Tasklist: 'Congelar', Task: 'Primeira tarefa', Status: 'Active' }),
        linha({ Project: '01b-Congelados', Tasklist: 'Congelado', Task: 'Segunda tarefa', Status: 'Active' }),
        linha({ Project: '01b-Congelados', Tasklist: 'Congelar', Task: 'Terceira tarefa', Status: 'Active' }),
      ]),
    );

    // A página nasce com o nome do Project, na posição seguinte à última.
    expect(gravacao.paginas[0]).toMatchObject({
      tenantId: TENANT_ID,
      name: '01b-Congelados',
      position: 5,
      createdById: USER_ID,
    });
    // Quem importa vira membro da página.
    expect(tx.taskPageMember.create).toHaveBeenCalledWith({
      data: { pageId: 'pagina-1', userId: USER_ID },
    });
    // Uma coluna por Tasklist na ordem de aparição, com a de concluído no fim.
    expect(gravacao.colunas.map((coluna) => coluna.name)).toEqual([
      'Congelar',
      'Congelado',
      'Concluído',
    ]);
    expect(gravacao.colunas.map((coluna) => coluna.position)).toEqual([0, 1, 2]);
    expect(gravacao.colunas[2]).toMatchObject({ isDone: true });
    // Uma tarefa por linha, na sua coluna.
    expect(gravacao.tarefas.map((tarefa) => tarefa.title)).toEqual([
      'Primeira tarefa',
      'Segunda tarefa',
      'Terceira tarefa',
    ]);
    expect(resumo).toMatchObject({
      page_id: 'pagina-1',
      page_name: '01b-Congelados',
      columns: 3,
      tasks: 3,
      subtasks: 0,
      comments: 0,
      skipped: [],
    });
    // A página nova chega no menu dos outros em tempo real.
    expect(realtime.emit).toHaveBeenCalledWith({
      tenantId: TENANT_ID,
      type: 'tasks.changed',
      payload: { scope: 'pages', action: 'created', page_id: 'pagina-1' },
    });
  });

  it('@spec:AC-437 e-mail casa com usuário do tenant; o que não casa cai no importador', async () => {
    await service.import(
      admin,
      arquivo([
        linha({
          Project: '01b-Congelados',
          Tasklist: 'Congelar',
          Task: 'Com responsáveis',
          'Assigned To': 'ana@net.com, naoexiste@net.com',
          Followers: 'carla@net.com',
          Status: 'Active',
        }),
        linha({
          Project: '01b-Congelados',
          Tasklist: 'Congelar',
          Task: 'Sem e-mail',
          Status: 'Active',
        }),
      ]),
    );

    const [comEmail, semEmail] = gravacao.tarefas;
    // O primeiro e-mail casado vira responsável; Followers vira participante.
    expect(comEmail).toMatchObject({ assigneeId: ANA_ID });
    expect(gravacao.participants).toEqual([
      { taskId: 'tarefa-1', userId: CARLA_ID },
    ]);
    // E-mail que não existe no tenant é ignorado e o importador assume.
    expect(semEmail).toMatchObject({
      assigneeId: USER_ID,
      createdById: USER_ID,
    });
    // Só e-mails ativos do próprio tenant entram na busca.
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: TENANT_ID,
          status: 'ACTIVE',
        }),
      }),
    );
  });

  it('@spec:AC-438 datas originais são guardadas e Status Completed cai na coluna Concluído', async () => {
    await service.import(
      admin,
      arquivo([
        linha({
          Project: '01b-Congelados',
          Tasklist: 'Congelado',
          Task: 'Tarefa feita',
          'Completion Date': '05/28/2020 17:35',
          Status: 'Completed',
        }),
        linha({
          Project: '01b-Congelados',
          Tasklist: 'Descongelado',
          Task: 'Tarefa em aberto',
          Status: 'Active',
        }),
        linha({
          Project: '01b-Congelados',
          Tasklist: 'Congelar',
          Task: 'Com vencimento',
          'Due Date': '05/03/2027 18:00',
          Status: 'Active',
        }),
      ]),
    );

    const [feita, aberta, vencendo] = gravacao.tarefas;
    // Completion Date vira completed_at e a tarefa vai para a coluna Concluído.
    expect(feita).toMatchObject({
      columnId: 'coluna-Concluído',
      completedAt: new Date('2020-05-28T17:35:00-03:00'),
    });
    // Creation Date ausente usa o relógio da importação.
    expect(feita.createdAt).toBeInstanceOf(Date);
    // Tarefa ativa fica na coluna do seu Tasklist, sem conclusão.
    expect(aberta).toMatchObject({
      columnId: 'coluna-Descongelado',
      completedAt: null,
      dueAt: null,
    });
    // Due Date vira o vencimento, no fuso do arquivo (-03:00).
    expect(vencendo).toMatchObject({
      columnId: 'coluna-Congelar',
      dueAt: new Date('2027-05-03T18:00:00-03:00'),
      completedAt: null,
    });
  });

  it('@spec:AC-439 linhas de Checklist viram subtarefas e linhas de Comments viram comentários', async () => {
    await service.import(
      admin,
      arquivo([
        linha({
          Project: '01b-Congelados',
          Tasklist: 'Congelar',
          Task: 'Com histórico',
          'Creation Date': '12/08/2026 12:14',
          Status: 'Active',
          Checklist: '# ligar para Aline\n# Ligar para cartório',
          Comments: '# cliente pediu revisão\n# revisão ok',
        }),
      ]),
    );

    expect(gravacao.subtasks).toHaveLength(2);
    expect(gravacao.subtasks[0]).toMatchObject({
      taskId: 'tarefa-1',
      title: 'ligar para Aline',
      position: 0,
    });
    expect(gravacao.subtasks[1]).toMatchObject({
      title: 'Ligar para cartório',
      position: 1,
    });
    expect(gravacao.comentarios).toHaveLength(2);
    expect(gravacao.comentarios[0]).toMatchObject({
      taskId: 'tarefa-1',
      userId: USER_ID,
      authorName: 'Carlos Admin',
      content: 'cliente pediu revisão',
      // `12/08/2026` é MM/DD (ASM-165): 8 de dezembro, fuso do arquivo (Q-073).
      createdAt: new Date('2026-12-08T12:14:00-03:00'),
    });
    expect(gravacao.comentarios[1]).toMatchObject({ content: 'revisão ok' });
  });

  it('@spec:AC-440 arquivo fora do formato é recusado com aviso claro', async () => {
    const semColuna = await catchBusinessError(
      service.import(admin, cru('A,B,C\n1,2,3\n', 'x.csv')),
    );
    expect(semColuna.getStatus()).toBe(400);
    expect(semColuna.code).toBe('IMPORT_INVALID_CSV');
    expect(semColuna.message).toContain('Coluna obrigatória ausente');
    expect(semColuna.message).toContain('Project');

    const semArquivo = await catchBusinessError(
      service.import(admin, undefined),
    );
    expect(semArquivo.code).toBe('IMPORT_INVALID_CSV');

    const errado = await catchBusinessError(
      service.import(admin, arquivo([linha({ Task: 'x' })], 'export.xlsx')),
    );
    expect(errado.code).toBe('IMPORT_INVALID_CSV');

    const gigante = await catchBusinessError(
      service.import(admin, {
        originalname: 'export.csv',
        mimetype: 'text/csv',
        size: MAX_TASK_IMPORT_BYTES + 1,
        buffer: Buffer.from('Project,Tasklist,Task\n'),
      }),
    );
    expect(gigante.getStatus()).toBe(400);
    expect(gigante.code).toBe('IMPORT_TOO_LARGE');

    const semPermissao = await catchBusinessError(
      service.import(
        vendedor,
        arquivo([
          linha({ Project: '01b', Tasklist: 'Congelar', Task: 'Tarefa' }),
        ]),
      ),
    );
    expect(semPermissao.getStatus()).toBe(403);
    expect(semPermissao.code).toBe('FORBIDDEN');

    // Nada foi gravado em nenhuma das recusas.
    expect(tx.taskPage.create).not.toHaveBeenCalled();
  });

  it('@spec:AC-441 linhas ruins ficam de fora e entram no resumo com o número da linha', async () => {
    const resumo = await service.import(
      admin,
      arquivo([
        linha({ Project: '01b-Congelados', Tasklist: 'Congelar', Task: 'Tarefa boa', Status: 'Active' }),
        linha({ Project: '01b-Congelados', Tasklist: 'Congelar', Status: 'Active' }),
        COLUNAS_EXPORT.join(','),
        linha({ Project: '01b-Congelados', Tasklist: 'Congelar', Task: 'Outra boa', Status: 'Active' }),
      ]),
    );

    expect(resumo.tasks).toBe(2);
    expect(gravacao.tarefas.map((tarefa) => tarefa.title)).toEqual([
      'Tarefa boa',
      'Outra boa',
    ]);
    expect(resumo.skipped).toEqual([
      { line: 3, reason: 'sem título' },
      { line: 4, reason: 'cabeçalho repetido' },
    ]);
  });
});
