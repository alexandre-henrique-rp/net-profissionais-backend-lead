import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { TaskBoardService } from './task-board.service.js';
import type { TaskPagesService } from './task-pages.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const PAGE_ID = '33333333-3333-4333-8333-333333333333';
const COLUNA_A = '44444444-4444-4444-8444-444444444444';
const COLUNA_B = '55555555-5555-4555-8555-555555555555';
const COLUNA_C = '66666666-6666-4666-8666-666666666666';
const COLUNA_DESCONHECIDA_ID = '77777777-7777-4777-8777-777777777777';
const TAREFA_1 = '88888888-8888-4888-8888-888888888888';
const TAREFA_2 = '99999999-9999-4999-8999-999999999999';
const TAREFA_DESCONHECIDA_ID = '12121212-1212-4121-8121-121212121212';

const membro: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-membro',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

/** Tarefa como o `select` do serviço devolve. */
function tarefa(overrides: Record<string, unknown> = {}) {
  return {
    id: TAREFA_1,
    columnId: COLUNA_A,
    title: 'Enviar proposta',
    description: 'x'.repeat(200),
    priority: 'ALTA',
    dueAt: null,
    completedAt: null,
    position: 0,
    assignee: { id: USER_ID, name: 'Vendedor' },
    participants: [{ user: { id: 'participante-1', name: 'Participante' } }],
    labels: [
      { label: { id: 'etiqueta-1', name: 'Urgente', colorHex: '#ef4444' } },
    ],
    ...overrides,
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

describe('TaskBoardService', () => {
  let prisma: {
    taskColumn: {
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
    };
    task: {
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
    };
    taskSubtask: { groupBy: ReturnType<typeof vi.fn> };
    taskComment: { groupBy: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let tx: {
    task: {
      findMany: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
  };
  let pages: { assertCanReadPage: ReturnType<typeof vi.fn> };
  let service: TaskBoardService;

  beforeEach(() => {
    tx = {
      task: {
        findMany: vi.fn(async () => []),
        update: vi.fn(async () => ({})),
        updateMany: vi.fn(async () => ({ count: 2 })),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          ...tarefa(),
          ...data,
        })),
      },
    };

    prisma = {
      taskColumn: {
        findFirst: vi.fn(async ({ where }: { where: { id: string } }) => {
          if (where.id === COLUNA_A) return { id: COLUNA_A, isDone: false };
          if (where.id === COLUNA_B) return { id: COLUNA_B, isDone: false };
          if (where.id === COLUNA_C) return { id: COLUNA_C, isDone: true };

          return null;
        }),
        findMany: vi.fn(async () => [
          {
            id: COLUNA_A,
            name: 'A fazer',
            position: 0,
            colorHex: null,
            isDone: false,
          },
          {
            id: COLUNA_C,
            name: 'Concluído',
            position: 1,
            colorHex: '#10b981',
            isDone: true,
          },
        ]),
      },
      task: {
        findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === TAREFA_1
            ? {
                id: TAREFA_1,
                pageId: PAGE_ID,
                columnId: COLUNA_A,
                completedAt: null,
              }
            : null,
        ),
        findMany: vi.fn(async () => [
          tarefa(),
          tarefa({
            id: TAREFA_2,
            columnId: COLUNA_C,
            title: 'Revisar contrato',
            description: null,
            assignee: null,
            participants: [],
            labels: [],
            completedAt: new Date('2026-12-15T12:00:00.000Z'),
          }),
        ]),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          ...tarefa(),
          ...data,
        })),
        aggregate: vi.fn(async () => ({ _max: { position: 2 } })),
      },
      taskSubtask: {
        groupBy: vi.fn(async ({ where }: { where: { completed?: boolean } }) =>
          where.completed
            ? [{ taskId: TAREFA_1, _count: { _all: 1 } }]
            : [{ taskId: TAREFA_1, _count: { _all: 3 } }],
        ),
      },
      taskComment: {
        groupBy: vi.fn(async () => [{ taskId: TAREFA_1, _count: { _all: 2 } }]),
      },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };

    pages = {
      assertCanReadPage: vi.fn(async () => ({
        id: PAGE_ID,
        name: 'Implantação',
        description: 'Tarefas do projeto',
      })),
    };

    service = new TaskBoardService(
      prisma as unknown as PrismaService,
      pages as unknown as TaskPagesService,
    );
  });

  describe('quadro', () => {
    it('monta colunas e cards com contadores, sem uma consulta por card @spec:AC-374', async () => {
      const quadro = await service.board(membro, PAGE_ID);

      expect(quadro.page).toEqual({
        id: PAGE_ID,
        name: 'Implantação',
        description: 'Tarefas do projeto',
      });
      expect(quadro.columns).toHaveLength(2);
      expect(quadro.columns[1].is_done).toBe(true);

      const card = quadro.columns[0].tasks[0];

      expect(card.description).toHaveLength(140);
      expect(card.assignee).toEqual({
        id: USER_ID,
        name: 'Vendedor',
        avatar_url: null,
      });
      expect(card.participants).toEqual([
        { id: 'participante-1', name: 'Participante', avatar_url: null },
      ]);
      expect(card.labels).toEqual([
        { id: 'etiqueta-1', name: 'Urgente', color_hex: '#ef4444' },
      ]);
      expect(card.subtasks_total).toBe(3);
      expect(card.subtasks_done).toBe(1);
      expect(card.comments_total).toBe(2);

      const semContadores = quadro.columns[1].tasks[0];

      expect(semContadores.subtasks_total).toBe(0);
      expect(semContadores.subtasks_done).toBe(0);
      expect(semContadores.comments_total).toBe(0);

      expect(prisma.task.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.taskSubtask.groupBy).toHaveBeenCalledTimes(2);
      expect(prisma.taskComment.groupBy).toHaveBeenCalledTimes(1);
    });

    it('o quadro não mostra coluna nem tarefa excluída @spec:AC-425', async () => {
      await service.board(membro, PAGE_ID);

      expect(prisma.taskColumn.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { pageId: PAGE_ID, deletedAt: null },
        }),
      );
      expect(prisma.task.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { pageId: PAGE_ID, tenantId: TENANT_ID, deletedAt: null },
        }),
      );
    });
  });

  describe('criação rápida', () => {
    it('cria a tarefa no topo da coluna deslocando as existentes em +1 @spec:AC-376', async () => {
      const card = await service.createTask(membro, PAGE_ID, {
        title: 'Enviar proposta',
        column_id: COLUNA_A,
      });

      expect(tx.task.updateMany).toHaveBeenCalledWith({
        where: { columnId: COLUNA_A, deletedAt: null },
        data: { position: { increment: 1 } },
      });
      expect(tx.task.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            tenantId: TENANT_ID,
            pageId: PAGE_ID,
            columnId: COLUNA_A,
            title: 'Enviar proposta',
            position: 0,
            priority: 'NORMAL',
            createdById: USER_ID,
            completedAt: null,
          },
        }),
      );
      expect(card.position).toBe(0);
      expect(card.subtasks_total).toBe(0);
      expect(card.completed_at).toBeNull();
    });

    it('tarefa criada em coluna de concluído já nasce concluída @spec:AC-376', async () => {
      await service.createTask(membro, PAGE_ID, {
        title: 'Revisar contrato',
        column_id: COLUNA_C,
      });

      expect(tx.task.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            columnId: COLUNA_C,
            position: 0,
            completedAt: expect.any(Date),
          }),
        }),
      );
    });

    it('recusa coluna que não existe na página @spec:AC-376', async () => {
      const erro = await catchBusinessError(
        service.createTask(membro, PAGE_ID, {
          title: 'Enviar proposta',
          column_id: COLUNA_DESCONHECIDA_ID,
        }),
      );

      expect(erro.getStatus()).toBe(404);
      expect(erro.code).toBe('TASK_COLUMN_NOT_FOUND');
      expect(tx.task.create).not.toHaveBeenCalled();
    });
  });

  describe('mover card', () => {
    it('move para outra coluna e normaliza as duas @spec:AC-377', async () => {
      tx.task.findMany
        .mockResolvedValueOnce([
          { id: 'tarefa-2', position: 0 },
          { id: 'tarefa-3', position: 1 },
        ])
        .mockResolvedValueOnce([{ id: 'tarefa-4', position: 0 }]);

      const movida = await service.moveTask(membro, TAREFA_1, {
        column_id: COLUNA_B,
        position: 1,
      });

      expect(tx.task.update).toHaveBeenNthCalledWith(1, {
        where: { id: TAREFA_1 },
        data: { columnId: COLUNA_B, position: 1, completedAt: null },
      });
      // Na coluna de destino, quem estava na posição 1 passou para 2.
      expect(tx.task.update).toHaveBeenCalledWith({
        where: { id: 'tarefa-3' },
        data: { position: 2 },
      });
      expect(movida).toEqual({
        id: TAREFA_1,
        column_id: COLUNA_B,
        position: 1,
        completed_at: null,
      });
    });

    it('reordena dentro da mesma coluna normalizando posições 0..n-1', async () => {
      tx.task.findMany.mockResolvedValueOnce([
        { id: TAREFA_1, position: 0 },
        { id: 'tarefa-2', position: 1 },
        { id: 'tarefa-3', position: 2 },
      ]);

      const movida = await service.moveTask(membro, TAREFA_1, {
        column_id: COLUNA_A,
        position: 2,
      });

      expect(tx.task.update).toHaveBeenCalledWith({
        where: { id: TAREFA_1 },
        data: { columnId: COLUNA_A, position: 2, completedAt: null },
      });
      expect(tx.task.update).toHaveBeenCalledWith({
        where: { id: 'tarefa-2' },
        data: { position: 0 },
      });
      expect(tx.task.update).toHaveBeenCalledWith({
        where: { id: 'tarefa-3' },
        data: { position: 1 },
      });
      expect(movida.position).toBe(2);
    });

    it('card que entra em coluna de concluído fica concluído @spec:AC-377', async () => {
      const movida = await service.moveTask(membro, TAREFA_1, {
        column_id: COLUNA_C,
      });

      expect(tx.task.update).toHaveBeenCalledWith({
        where: { id: TAREFA_1 },
        data: {
          columnId: COLUNA_C,
          position: 0,
          completedAt: expect.any(Date),
        },
      });
      expect(movida.completed_at).toBeInstanceOf(Date);
    });

    it('posição acima do fim vai para o fim da coluna @spec:AC-377', async () => {
      tx.task.findMany
        .mockResolvedValueOnce([{ id: 'tarefa-2', position: 0 }])
        .mockResolvedValueOnce([]);

      const movida = await service.moveTask(membro, TAREFA_1, {
        column_id: COLUNA_B,
        position: 99,
      });

      expect(movida.position).toBe(1);
    });

    it('recusa tarefa inexistente e destino de outra página @spec:AC-377', async () => {
      const inexistente = await catchBusinessError(
        service.moveTask(membro, TAREFA_DESCONHECIDA_ID, {}),
      );
      const destinoInvalido = await catchBusinessError(
        service.moveTask(membro, TAREFA_1, {
          column_id: COLUNA_DESCONHECIDA_ID,
        }),
      );

      expect(inexistente.getStatus()).toBe(404);
      expect(inexistente.code).toBe('TASK_NOT_FOUND');
      expect(destinoInvalido.getStatus()).toBe(404);
      expect(destinoInvalido.code).toBe('TASK_COLUMN_NOT_FOUND');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});
