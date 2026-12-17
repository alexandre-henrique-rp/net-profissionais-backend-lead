import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { TaskColumnsService } from './task-columns.service.js';
import type { TaskPagesService } from './task-pages.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const PAGE_ID = '33333333-3333-4333-8333-333333333333';
const COLUNA_ID = '44444444-4444-4444-8444-444444444444';
const OUTRA_COLUNA_ID = '55555555-5555-4555-8555-555555555555';
const DESTINO_ID = '66666666-6666-4666-8666-666666666666';
const COLUNA_DESCONHECIDA_ID = '77777777-7777-4777-8777-777777777777';

const membro: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-membro',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

const semAcesso: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-sem-acesso',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

/** Coluna como o `select` do serviço devolve. */
function coluna(overrides: Record<string, unknown> = {}) {
  return {
    id: COLUNA_ID,
    pageId: PAGE_ID,
    name: 'A fazer',
    position: 0,
    colorHex: null,
    isDone: false,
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

describe('TaskColumnsService', () => {
  let prisma: {
    taskColumn: {
      findFirst: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
    };
    task: { count: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let tx: {
    taskColumn: {
      create: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    task: {
      aggregate: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
  };
  let pages: { assertCanReadPage: ReturnType<typeof vi.fn> };
  let service: TaskColumnsService;

  beforeEach(() => {
    tx = {
      taskColumn: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          ...coluna({ id: 'nova' }),
          ...data,
        })),
        findMany: vi.fn(async () => [
          coluna(),
          coluna({ id: OUTRA_COLUNA_ID, name: 'Fazendo', position: 1 }),
        ]),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => ({ ...coluna({ id: where.id }), ...data }),
        ),
        delete: vi.fn(async () => ({})),
      },
      task: {
        aggregate: vi.fn(async () => ({ _max: { position: 4 } })),
        findMany: vi.fn(async () => [
          { id: 'tarefa-1', completedAt: null },
          { id: 'tarefa-2', completedAt: null },
        ]),
        update: vi.fn(async () => ({})),
        updateMany: vi.fn(async () => ({ count: 2 })),
      },
    };

    prisma = {
      taskColumn: {
        findFirst: vi.fn(async ({ where }: { where: { id: string } }) => {
          if (where.id === COLUNA_ID) return coluna();
          if (where.id === DESTINO_ID) {
            return coluna({
              id: DESTINO_ID,
              name: 'Concluído',
              position: 2,
              isDone: true,
            });
          }

          return null;
        }),
        aggregate: vi.fn(async () => ({ _max: { position: 1 } })),
      },
      task: { count: vi.fn(async () => 0) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };

    pages = {
      assertCanReadPage: vi.fn(async () => ({
        id: PAGE_ID,
        name: 'Implantação',
        description: null,
      })),
    };

    service = new TaskColumnsService(
      prisma as unknown as PrismaService,
      pages as unknown as TaskPagesService,
    );
  });

  describe('criação', () => {
    it('cria a coluna no fim e devolve a ordem normalizada @spec:AC-375', async () => {
      tx.taskColumn.findMany.mockResolvedValue([
        coluna(),
        coluna({ id: OUTRA_COLUNA_ID, name: 'Fazendo', position: 1 }),
        coluna({ id: 'nova', name: 'Revisão', position: 5 }),
      ]);

      const criada = await service.create(membro, PAGE_ID, {
        name: 'Revisão',
      });

      expect(tx.taskColumn.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            pageId: PAGE_ID,
            name: 'Revisão',
            position: 0,
            colorHex: null,
            isDone: false,
          },
        }),
      );
      // A coluna que estava com posição 5 foi renumerada para 2.
      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: 'nova' },
        data: { position: 2 },
      });
      expect(criada.id).toBe('nova');
      expect(criada.page_id).toBe(PAGE_ID);
      expect(criada.position).toBe(2);
    });

    it('recusa quem não pode abrir a página @spec:AC-375', async () => {
      pages.assertCanReadPage.mockRejectedValue(
        new BusinessException(
          403,
          'FORBIDDEN',
          'Você não é membro desta página.',
        ),
      );

      const erro = await catchBusinessError(
        service.create(semAcesso, PAGE_ID, { name: 'Revisão' }),
      );

      expect(erro.getStatus()).toBe(403);
      expect(tx.taskColumn.create).not.toHaveBeenCalled();
    });
  });

  describe('edição', () => {
    it('renomeia e reordena a coluna @spec:AC-375', async () => {
      // Depois do `update`, o banco já devolve a coluna com o nome novo.
      tx.taskColumn.findMany.mockResolvedValue([
        coluna({ name: 'Em revisão', position: 0 }),
        coluna({ id: OUTRA_COLUNA_ID, name: 'Fazendo', position: 1 }),
      ]);

      const atualizada = await service.update(membro, COLUNA_ID, {
        name: 'Em revisão',
        position: 0,
      });

      // A posição não vai no `update` do campo: ela entra pela ordenação.
      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: COLUNA_ID },
        data: { name: 'Em revisão' },
      });
      expect(atualizada.name).toBe('Em revisão');
      expect(atualizada.position).toBe(0);
    });

    it('insere a coluna na posição pedida mesmo com outra na mesma posição @spec:AC-375', async () => {
      tx.taskColumn.findMany.mockResolvedValue([
        coluna(),
        coluna({ id: OUTRA_COLUNA_ID, name: 'Fazendo', position: 1 }),
      ]);

      const atualizada = await service.update(membro, COLUNA_ID, {
        position: 1,
      });

      // A coluna movida entra no índice 1 e a que estava na 1 desce para 0.
      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: OUTRA_COLUNA_ID },
        data: { position: 0 },
      });
      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: COLUNA_ID },
        data: { position: 1 },
      });
      expect(atualizada.position).toBe(1);
    });

    it('reordena quadro com 4 colunas sem update vazio e persiste posições normalizadas @spec:AC-375', async () => {
      const COLUNA_3_ID = '88888888-8888-4888-8888-888888888888';
      const COLUNA_4_ID = '99999999-9999-4999-8999-999999999999';

      tx.taskColumn.findMany.mockResolvedValue([
        coluna({ id: COLUNA_ID, name: 'Backlog', position: 0 }),
        coluna({ id: OUTRA_COLUNA_ID, name: 'Fazendo', position: 1 }),
        coluna({ id: COLUNA_3_ID, name: 'Revisão', position: 2 }),
        coluna({ id: COLUNA_4_ID, name: 'Concluído', position: 3, isDone: true }),
      ]);

      const movidaFrente = await service.update(membro, COLUNA_ID, {
        position: 2,
      });

      expect(tx.taskColumn.update).not.toHaveBeenCalledWith({
        where: { id: COLUNA_ID },
        data: {},
      });
      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: OUTRA_COLUNA_ID },
        data: { position: 0 },
      });
      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: COLUNA_3_ID },
        data: { position: 1 },
      });
      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: COLUNA_ID },
        data: { position: 2 },
      });
      expect(movidaFrente.position).toBe(2);

      tx.taskColumn.update.mockClear();
      prisma.taskColumn.findFirst.mockResolvedValueOnce(
        coluna({ id: COLUNA_4_ID, name: 'Concluído', position: 3, isDone: true }),
      );
      tx.taskColumn.findMany.mockResolvedValue([
        coluna({ id: OUTRA_COLUNA_ID, name: 'Fazendo', position: 0 }),
        coluna({ id: COLUNA_3_ID, name: 'Revisão', position: 1 }),
        coluna({ id: COLUNA_ID, name: 'Backlog', position: 2 }),
        coluna({ id: COLUNA_4_ID, name: 'Concluído', position: 3, isDone: true }),
      ]);

      const movidaInicio = await service.update(membro, COLUNA_4_ID, {
        position: 0,
      });

      expect(tx.taskColumn.update).not.toHaveBeenCalledWith({
        where: { id: COLUNA_4_ID },
        data: {},
      });
      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: COLUNA_4_ID },
        data: { position: 0 },
      });
      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: OUTRA_COLUNA_ID },
        data: { position: 1 },
      });
      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: COLUNA_3_ID },
        data: { position: 2 },
      });
      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: COLUNA_ID },
        data: { position: 3 },
      });
      expect(movidaInicio.position).toBe(0);
    });

    it('marcar a coluna como concluído conclui as tarefas dela @spec:AC-375', async () => {
      await service.update(membro, COLUNA_ID, { is_done: true });

      expect(tx.task.updateMany).toHaveBeenCalledWith({
        where: { columnId: COLUNA_ID, completedAt: null },
        data: { completedAt: expect.any(Date) },
      });
    });

    it('desmarcar a coluna de concluído limpa as tarefas dela @spec:AC-375', async () => {
      prisma.taskColumn.findFirst.mockResolvedValue(
        coluna({ isDone: true, position: 2 }),
      );

      await service.update(membro, COLUNA_ID, { is_done: false });

      expect(tx.task.updateMany).toHaveBeenCalledWith({
        where: { columnId: COLUNA_ID, completedAt: { not: null } },
        data: { completedAt: null },
      });
    });

    it('recusa coluna inexistente e id malformado @spec:AC-375', async () => {
      const inexistente = await catchBusinessError(
        service.update(membro, COLUNA_DESCONHECIDA_ID, { name: 'X' }),
      );
      const malformado = await catchBusinessError(
        service.update(membro, 'nao-e-uuid', { name: 'X' }),
      );

      expect(inexistente.getStatus()).toBe(404);
      expect(inexistente.code).toBe('TASK_COLUMN_NOT_FOUND');
      expect(malformado.getStatus()).toBe(404);
    });
  });

  describe('exclusão', () => {
    it('exclui coluna vazia direto, carimbando a exclusão lógica @spec:AC-375', async () => {
      const resultado = await service.remove(membro, COLUNA_ID);

      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: COLUNA_ID },
        data: { deletedAt: expect.any(Date) },
      });
      expect(resultado).toEqual({
        deleted: true,
        id: COLUNA_ID,
        moved: 0,
      });
    });

    it('recusa excluir coluna com tarefa sem destino @spec:AC-375', async () => {
      prisma.task.count.mockResolvedValue(2);

      const erro = await catchBusinessError(service.remove(membro, COLUNA_ID));

      expect(erro.getStatus()).toBe(422);
      expect(erro.code).toBe('COLUMN_NOT_EMPTY');
      expect(erro.details).toEqual({ tasks: 2 });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('exclui coluna com tarefa movendo as tarefas para o destino @spec:AC-375', async () => {
      prisma.task.count.mockResolvedValue(2);

      const resultado = await service.remove(membro, COLUNA_ID, DESTINO_ID);

      expect(tx.task.update).toHaveBeenNthCalledWith(1, {
        where: { id: 'tarefa-1' },
        data: {
          columnId: DESTINO_ID,
          position: 5,
          completedAt: expect.any(Date),
        },
      });
      expect(tx.task.update).toHaveBeenNthCalledWith(2, {
        where: { id: 'tarefa-2' },
        data: {
          columnId: DESTINO_ID,
          position: 6,
          completedAt: expect.any(Date),
        },
      });
      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: COLUNA_ID },
        data: { deletedAt: expect.any(Date) },
      });
      expect(resultado).toEqual({
        deleted: true,
        id: COLUNA_ID,
        moved: 2,
      });
    });

    it('recusa destino que não existe na página e a própria coluna @spec:AC-375', async () => {
      prisma.task.count.mockResolvedValue(1);

      const inexistente = await catchBusinessError(
        service.remove(membro, COLUNA_ID, 'coluna-de-outra-pagina'),
      );
      const mesmaColuna = await catchBusinessError(
        service.remove(membro, COLUNA_ID, COLUNA_ID),
      );

      expect(inexistente.getStatus()).toBe(404);
      expect(inexistente.code).toBe('TASK_COLUMN_NOT_FOUND');
      expect(mesmaColuna.getStatus()).toBe(422);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('conta só as tarefas não excluídas e restaura a coluna @spec:AC-426', async () => {
      prisma.task.count.mockResolvedValue(0);

      await service.remove(membro, COLUNA_ID);

      expect(prisma.task.count).toHaveBeenCalledWith({
        where: { columnId: COLUNA_ID, deletedAt: null },
      });

      const restaurada = await service.restore(membro, COLUNA_ID);

      expect(tx.taskColumn.update).toHaveBeenCalledWith({
        where: { id: COLUNA_ID },
        data: { deletedAt: null },
      });
      expect(restaurada.id).toBe(COLUNA_ID);
    });
  });
});
