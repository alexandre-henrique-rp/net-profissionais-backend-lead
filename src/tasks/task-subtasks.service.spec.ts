import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { TaskDetailService } from './task-detail.service.js';
import { TaskSubtasksService } from './task-subtasks.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const PAGE_ID = '33333333-3333-4333-8333-333333333333';
const TAREFA_ID = '44444444-4444-4444-8444-444444444444';
const SUB_1 = '55555555-5555-4555-8555-555555555555';
const SUB_2 = '66666666-6666-4666-8666-666666666666';
const SUB_3 = '77777777-7777-4777-8777-777777777777';

const membro: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-membro',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

function subtarefa(overrides: Record<string, unknown> = {}) {
  return {
    id: SUB_1,
    taskId: TAREFA_ID,
    title: 'Revisar valores',
    completed: false,
    position: 0,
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

describe('TaskSubtasksService', () => {
  let prisma: {
    taskSubtask: {
      aggregate: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let tx: {
    taskSubtask: {
      findMany: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
  };
  let detail: { assertCanEditTask: ReturnType<typeof vi.fn> };
  let service: TaskSubtasksService;

  beforeEach(() => {
    tx = {
      taskSubtask: {
        findMany: vi.fn(async () => [
          { id: SUB_2, position: 0 },
          { id: SUB_3, position: 1 },
        ]),
        update: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
      },
    };

    prisma = {
      taskSubtask: {
        aggregate: vi.fn(async () => ({ _max: { position: 1 } })),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          ...subtarefa(),
          ...data,
        })),
        findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === SUB_1 ? subtarefa() : null,
        ),
        findMany: vi.fn(async () => [
          subtarefa(),
          subtarefa({ id: SUB_2, title: 'Anexar cronograma', position: 1 }),
          subtarefa({ id: SUB_3, title: 'Enviar ao cliente', position: 2 }),
        ]),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => ({ ...subtarefa({ id: where.id }), ...data }),
        ),
        delete: vi.fn(async () => ({})),
      },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };

    detail = {
      assertCanEditTask: vi.fn(async () => ({
        id: TAREFA_ID,
        pageId: PAGE_ID,
      })),
    };

    service = new TaskSubtasksService(
      prisma as unknown as PrismaService,
      detail as unknown as TaskDetailService,
    );
  });

  it('cria a subtarefa no fim da lista @spec:AC-383', async () => {
    const criada = await service.create(membro, TAREFA_ID, {
      title: 'Revisar valores',
    });

    expect(prisma.taskSubtask.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { taskId: TAREFA_ID, title: 'Revisar valores', position: 2 },
      }),
    );
    expect(criada.position).toBe(2);
    expect(criada.task_id).toBe(TAREFA_ID);
  });

  it('renomeia e conclui a subtarefa @spec:AC-383', async () => {
    const atualizada = await service.update(membro, TAREFA_ID, SUB_1, {
      title: 'Revisar valores e prazos',
      completed: true,
    });

    expect(prisma.taskSubtask.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: SUB_1 },
        data: { title: 'Revisar valores e prazos', completed: true },
      }),
    );
    expect(atualizada.completed).toBe(true);
  });

  it('reordena num único pedido, na ordem enviada @spec:AC-383', async () => {
    prisma.taskSubtask.findMany.mockResolvedValueOnce([
      { id: SUB_1 },
      { id: SUB_2 },
      { id: SUB_3 },
    ]);

    const ordenadas = await service.reorder(membro, TAREFA_ID, {
      ordered_ids: [SUB_3, SUB_1, SUB_2],
    });

    expect(tx.taskSubtask.update).toHaveBeenNthCalledWith(1, {
      where: { id: SUB_3 },
      data: { position: 0 },
    });
    expect(tx.taskSubtask.update).toHaveBeenNthCalledWith(2, {
      where: { id: SUB_1 },
      data: { position: 1 },
    });
    expect(tx.taskSubtask.update).toHaveBeenNthCalledWith(3, {
      where: { id: SUB_2 },
      data: { position: 2 },
    });
    expect(ordenadas).toHaveLength(3);
  });

  it('recusa reordenação que não bate com as subtarefas atuais @spec:AC-383', async () => {
    prisma.taskSubtask.findMany.mockResolvedValueOnce([
      { id: SUB_1 },
      { id: SUB_2 },
      { id: SUB_3 },
    ]);

    const erro = await catchBusinessError(
      service.reorder(membro, TAREFA_ID, { ordered_ids: [SUB_1, SUB_2] }),
    );

    expect(erro.getStatus()).toBe(422);
    expect(erro.code).toBe('TASK_SUBTASK_ORDER_MISMATCH');
    expect(erro.details).toEqual({ expected: 3, received: 2 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('exclui a subtarefa e renumera as restantes @spec:AC-383', async () => {
    const removida = await service.remove(membro, TAREFA_ID, SUB_1);

    expect(tx.taskSubtask.delete).toHaveBeenCalledWith({
      where: { id: SUB_1 },
    });
    expect(removida).toEqual({ deleted: true, id: SUB_1 });
    // As duas restantes já estavam em 0 e 1: nada a renumerar.
    expect(tx.taskSubtask.update).not.toHaveBeenCalled();
  });

  it('recusa subtarefa que não é desta tarefa @spec:AC-383', async () => {
    const erro = await catchBusinessError(
      service.remove(membro, TAREFA_ID, SUB_3),
    );

    expect(erro.getStatus()).toBe(404);
    expect(erro.code).toBe('TASK_SUBTASK_NOT_FOUND');
  });
});
