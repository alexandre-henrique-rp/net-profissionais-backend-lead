import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { TaskBoardService } from './task-board.service.js';
import { TaskDetailService } from './task-detail.service.js';
import type { TaskPagesService } from './task-pages.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const OUTRO_MEMBRO_ID = '33333333-3333-4333-8333-333333333333';
const NAO_MEMBRO_ID = '44444444-4444-4444-8444-444444444444';
const INATIVO_ID = '55555555-5555-4555-8555-555555555555';
const PAGE_ID = '66666666-6666-4666-8666-666666666666';
const COLUNA_ID = '77777777-7777-4777-8777-777777777777';
const TAREFA_ID = '88888888-8888-4888-8888-888888888888';
const LABEL_ID = '99999999-9999-4999-8999-999999999999';

const membro: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-membro',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

const admin: AuthUser = {
  ...membro,
  userId: OUTRO_MEMBRO_ID,
  sessionId: 'sess-admin',
  role: 'ADMIN',
  operationalRole: 'ADMIN',
};

/** Pessoas da corporação que o mock devolve, respeitando o tenant. */
const PESSOAS = [
  {
    id: USER_ID,
    tenantId: TENANT_ID,
    status: 'ACTIVE',
    operationalRole: 'VENDEDOR',
  },
  {
    id: OUTRO_MEMBRO_ID,
    tenantId: TENANT_ID,
    status: 'ACTIVE',
    operationalRole: 'ADMIN',
  },
  {
    id: NAO_MEMBRO_ID,
    tenantId: TENANT_ID,
    status: 'ACTIVE',
    operationalRole: 'VENDEDOR',
  },
  {
    id: INATIVO_ID,
    tenantId: TENANT_ID,
    status: 'PENDING',
    operationalRole: 'VENDEDOR',
  },
];

/** Membros da página: o vendedor e o administrador. */
const MEMBROS_DA_PAGINA = [USER_ID, OUTRO_MEMBRO_ID];

function tarefa(overrides: Record<string, unknown> = {}) {
  return {
    id: TAREFA_ID,
    pageId: PAGE_ID,
    columnId: COLUNA_ID,
    title: 'Enviar proposta',
    description: 'Apresentação da proposta comercial',
    priority: 'ALTA',
    dueAt: null,
    completedAt: null,
    position: 0,
    createdAt: new Date('2026-12-15T10:00:00.000Z'),
    createdById: USER_ID,
    createdBy: { id: USER_ID, name: 'Ana Vendedora' },
    assignee: { id: USER_ID, name: 'Ana Vendedora' },
    participants: [{ user: { id: OUTRO_MEMBRO_ID, name: 'Carlos Dias' } }],
    labels: [{ label: { id: LABEL_ID, name: 'Urgente', colorHex: '#ef4444' } }],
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

describe('TaskDetailService', () => {
  let prisma: {
    task: {
      findFirst: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    taskColumn: { findMany: ReturnType<typeof vi.fn> };
    taskSubtask: { findMany: ReturnType<typeof vi.fn> };
    taskComment: { findMany: ReturnType<typeof vi.fn> };
    taskView: { findMany: ReturnType<typeof vi.fn> };
    taskAttachment: { findMany: ReturnType<typeof vi.fn> };
    taskParticipant: {
      createMany: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
    };
    taskLabel: { findFirst: ReturnType<typeof vi.fn> };
    taskLabelLink: {
      createMany: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
    };
    user: { findMany: ReturnType<typeof vi.fn> };
    taskPageMember: { findMany: ReturnType<typeof vi.fn> };
  };
  let pages: { assertCanReadPage: ReturnType<typeof vi.fn> };
  let board: { moveTask: ReturnType<typeof vi.fn> };
  let service: TaskDetailService;

  beforeEach(() => {
    prisma = {
      task: {
        findFirst: vi.fn(async () => tarefa()),
        update: vi.fn(async () => tarefa()),
        delete: vi.fn(async () => ({})),
      },
      taskColumn: {
        findMany: vi.fn(async () => [
          { id: COLUNA_ID, isDone: false },
          { id: 'col-done', isDone: true },
        ]),
      },
      taskSubtask: {
        findMany: vi.fn(async () => [
          {
            id: 'sub-1',
            title: 'Revisar valores',
            completed: true,
            position: 0,
          },
          {
            id: 'sub-2',
            title: 'Anexar cronograma',
            completed: false,
            position: 1,
          },
          {
            id: 'sub-3',
            title: 'Enviar ao cliente',
            completed: false,
            position: 2,
          },
        ]),
      },
      taskComment: { findMany: vi.fn(async () => []) },
      taskView: { findMany: vi.fn(async () => []) },
      taskAttachment: { findMany: vi.fn(async () => []) },
      taskParticipant: {
        createMany: vi.fn(async () => ({ count: 1 })),
        deleteMany: vi.fn(async () => ({ count: 1 })),
        findMany: vi.fn(async () => [
          { user: { id: OUTRO_MEMBRO_ID, name: 'Carlos Dias' } },
        ]),
      },
      taskLabel: {
        findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === LABEL_ID ? { id: LABEL_ID } : null,
        ),
      },
      taskLabelLink: {
        createMany: vi.fn(async () => ({ count: 1 })),
        deleteMany: vi.fn(async () => ({ count: 1 })),
        findMany: vi.fn(async () => [
          { label: { id: LABEL_ID, name: 'Urgente', colorHex: '#ef4444' } },
        ]),
      },
      user: {
        findMany: vi.fn(
          async ({
            where,
          }: {
            where: { tenantId: string; id: { in: string[] } };
          }) =>
            PESSOAS.filter(
              (pessoa) =>
                pessoa.tenantId === where.tenantId &&
                (where.id?.in ?? []).includes(pessoa.id),
            ).map((pessoa) => ({
              id: pessoa.id,
              status: pessoa.status,
              operationalRole: pessoa.operationalRole,
            })),
        ),
      },
      taskPageMember: {
        findMany: vi.fn(
          async ({ where }: { where: { userId: { in: string[] } } }) =>
            (where.userId?.in ?? [])
              .filter((id) => MEMBROS_DA_PAGINA.includes(id))
              .map((userId) => ({ userId })),
        ),
      },
    };

    pages = {
      assertCanReadPage: vi.fn(async () => ({
        id: PAGE_ID,
        name: 'Implantação',
        description: null,
      })),
    };
    board = { moveTask: vi.fn(async () => ({})) };

    service = new TaskDetailService(
      prisma as unknown as PrismaService,
      pages as unknown as TaskPagesService,
      board as unknown as TaskBoardService,
    );
  });

  describe('tarefa completa', () => {
    it('devolve campos, envolvidos, etiquetas, subtarefas e progresso @spec:AC-381', async () => {
      const detalhe = await service.get(membro, TAREFA_ID);

      expect(detalhe.title).toBe('Enviar proposta');
      expect(detalhe.description).toBe('Apresentação da proposta comercial');
      expect(detalhe.assignee).toEqual({
        id: USER_ID,
        name: 'Ana Vendedora',
        avatar_url: null,
      });
      expect(detalhe.participants).toEqual([
        { id: OUTRO_MEMBRO_ID, name: 'Carlos Dias', avatar_url: null },
      ]);
      expect(detalhe.labels).toEqual([
        { id: LABEL_ID, name: 'Urgente', color_hex: '#ef4444' },
      ]);
      expect(detalhe.subtasks.map((subtarefa) => subtarefa.id)).toEqual([
        'sub-1',
        'sub-2',
        'sub-3',
      ]);
      expect(detalhe.subtasks_total).toBe(3);
      expect(detalhe.subtasks_done).toBe(1);
      expect(detalhe.attachments).toEqual([]);
      expect(detalhe.created_by).toEqual({
        id: USER_ID,
        name: 'Ana Vendedora',
        avatar_url: null,
      });
    });

    it('recusa tarefa inexistente e id malformado @spec:AC-381', async () => {
      prisma.task.findFirst.mockResolvedValue(null);

      const inexistente = await catchBusinessError(
        service.get(membro, TAREFA_ID),
      );
      const malformado = await catchBusinessError(
        service.get(membro, 'nao-e-uuid'),
      );

      expect(inexistente.getStatus()).toBe(404);
      expect(inexistente.code).toBe('TASK_NOT_FOUND');
      expect(malformado.getStatus()).toBe(404);
    });
  });

  describe('edição', () => {
    it('salva título, descrição, prioridade e vencimento @spec:AC-382', async () => {
      await service.update(membro, TAREFA_ID, {
        title: 'Enviar proposta revisada',
        description: 'Com o cronograma',
        priority: 'URGENTE',
        due_at: '2026-12-20T12:00:00.000Z',
      });

      expect(prisma.task.update).toHaveBeenCalledWith({
        where: { id: TAREFA_ID },
        data: {
          title: 'Enviar proposta revisada',
          description: 'Com o cronograma',
          priority: 'URGENTE',
          dueAt: new Date('2026-12-20T12:00:00.000Z'),
        },
      });
    });

    it('limpa descrição, vencimento e responsável com nulo ou vazio @spec:AC-382', async () => {
      await service.update(membro, TAREFA_ID, {
        description: '',
        due_at: null,
        assignee_id: null,
      });

      expect(prisma.task.update).toHaveBeenCalledWith({
        where: { id: TAREFA_ID },
        data: { description: null, dueAt: null, assigneeId: null },
      });
    });

    it('recusa responsável que não é membro da página @spec:AC-382', async () => {
      const erro = await catchBusinessError(
        service.update(membro, TAREFA_ID, { assignee_id: NAO_MEMBRO_ID }),
      );

      expect(erro.getStatus()).toBe(422);
      expect(erro.code).toBe('INVALID_USERS');
      expect(erro.details).toEqual({ user_ids: [NAO_MEMBRO_ID] });
      expect(prisma.task.update).not.toHaveBeenCalled();
    });

    it('delega a movimentação para o quadro @spec:AC-382', async () => {
      await service.update(membro, TAREFA_ID, {
        column_id: COLUNA_ID,
        position: 2,
      });

      expect(board.moveTask).toHaveBeenCalledWith(membro, TAREFA_ID, {
        column_id: COLUNA_ID,
        position: 2,
      });
    });
  });

  describe('participantes e exclusão', () => {
    it('adiciona participante que é membro e recusa quem não é @spec:AC-385', async () => {
      const participantes = await service.addParticipant(membro, TAREFA_ID, {
        user_id: OUTRO_MEMBRO_ID,
      });

      expect(prisma.taskParticipant.createMany).toHaveBeenCalledWith({
        data: [{ taskId: TAREFA_ID, userId: OUTRO_MEMBRO_ID }],
        skipDuplicates: true,
      });
      expect(participantes).toEqual([
        { id: OUTRO_MEMBRO_ID, name: 'Carlos Dias' },
      ]);

      const erro = await catchBusinessError(
        service.addParticipant(membro, TAREFA_ID, { user_id: INATIVO_ID }),
      );

      expect(erro.getStatus()).toBe(422);
      expect(erro.details).toEqual({ user_ids: [INATIVO_ID] });
    });

    it('remove participante e recusa quem não é participante @spec:AC-385', async () => {
      const removido = await service.removeParticipant(
        membro,
        TAREFA_ID,
        OUTRO_MEMBRO_ID,
      );

      expect(removido).toEqual({
        deleted: true,
        task_id: TAREFA_ID,
        user_id: OUTRO_MEMBRO_ID,
      });

      prisma.taskParticipant.deleteMany.mockResolvedValue({ count: 0 });

      const erro = await catchBusinessError(
        service.removeParticipant(membro, TAREFA_ID, NAO_MEMBRO_ID),
      );

      expect(erro.getStatus()).toBe(404);
      expect(erro.code).toBe('TASK_PARTICIPANT_NOT_FOUND');
    });

    it('só quem criou ou o Administrador exclui a tarefa @spec:AC-385', async () => {
      const criado = await service.remove(membro, TAREFA_ID);

      expect(criado).toEqual({ deleted: true, id: TAREFA_ID });
      expect(prisma.task.update).toHaveBeenCalledWith({
        where: { id: TAREFA_ID },
        data: { deletedAt: expect.any(Date) },
      });

      prisma.task.findFirst.mockResolvedValue(
        tarefa({ createdById: OUTRO_MEMBRO_ID }),
      );

      const erro = await catchBusinessError(service.remove(membro, TAREFA_ID));

      expect(erro.getStatus()).toBe(403);
      expect(erro.code).toBe('FORBIDDEN');

      const peloAdmin = await service.remove(admin, TAREFA_ID);

      expect(peloAdmin.deleted).toBe(true);
    });

    it('a exclusão é lógica e a leitura passa a filtrar o item excluído @spec:AC-423', async () => {
      await service.remove(membro, TAREFA_ID);

      const leitura = prisma.task.findFirst.mock.calls.at(-1)?.[0] as {
        where: Record<string, unknown>;
      };

      expect(leitura.where).toMatchObject({
        id: TAREFA_ID,
        tenantId: TENANT_ID,
        deletedAt: null,
        page: { deletedAt: null },
      });

      // Item excluído não abre: responde como se nunca tivesse existido.
      prisma.task.findFirst.mockResolvedValue(null);

      const erro = await catchBusinessError(service.get(membro, TAREFA_ID));

      expect(erro.getStatus()).toBe(404);
      expect(erro.code).toBe('TASK_NOT_FOUND');
    });

    it('restaurar devolve a tarefa com subtarefas, comentários e etiquetas @spec:AC-424', async () => {
      const restaurada = await service.restore(membro, TAREFA_ID);

      expect(prisma.task.update).toHaveBeenCalledWith({
        where: { id: TAREFA_ID },
        data: { deletedAt: null },
      });
      expect(restaurada.id).toBe(TAREFA_ID);
      expect(restaurada.subtasks).toHaveLength(3);
      expect(restaurada.labels).toEqual([
        { id: LABEL_ID, name: 'Urgente', color_hex: '#ef4444' },
      ]);
      expect(restaurada.participants).toEqual([
        { id: OUTRO_MEMBRO_ID, name: 'Carlos Dias', avatar_url: null },
      ]);
    });

    it('só quem pode excluir restaura a tarefa @spec:AC-426', async () => {
      prisma.task.findFirst.mockResolvedValue(
        tarefa({ createdById: OUTRO_MEMBRO_ID }),
      );

      const erro = await catchBusinessError(service.restore(membro, TAREFA_ID));

      expect(erro.getStatus()).toBe(403);
      expect(erro.code).toBe('FORBIDDEN');

      const peloAdmin = await service.restore(admin, TAREFA_ID);

      expect(peloAdmin.id).toBe(TAREFA_ID);
    });
  });

  describe('etiquetas da tarefa', () => {
    it('vincula etiqueta da página e recusa etiqueta de outra página @spec:AC-384', async () => {
      const etiquetas = await service.linkLabel(membro, TAREFA_ID, {
        label_id: LABEL_ID,
      });

      expect(prisma.taskLabelLink.createMany).toHaveBeenCalledWith({
        data: [{ taskId: TAREFA_ID, labelId: LABEL_ID }],
        skipDuplicates: true,
      });
      expect(etiquetas).toEqual([
        { id: LABEL_ID, name: 'Urgente', color_hex: '#ef4444' },
      ]);

      const erro = await catchBusinessError(
        service.linkLabel(membro, TAREFA_ID, { label_id: 'outra-pagina' }),
      );

      expect(erro.getStatus()).toBe(404);
      expect(erro.code).toBe('TASK_LABEL_NOT_FOUND');
    });

    it('desvincula etiqueta que está na tarefa @spec:AC-384', async () => {
      const desvinculada = await service.unlinkLabel(
        membro,
        TAREFA_ID,
        LABEL_ID,
      );

      expect(desvinculada).toEqual({
        deleted: true,
        task_id: TAREFA_ID,
        label_id: LABEL_ID,
      });

      prisma.taskLabelLink.deleteMany.mockResolvedValue({ count: 0 });

      const erro = await catchBusinessError(
        service.unlinkLabel(membro, TAREFA_ID, LABEL_ID),
      );

      expect(erro.getStatus()).toBe(404);
    });
  });

  describe('concluir e reabrir tarefa', () => {
    it('move para o topo da coluna isDone ao concluir quando ela existe', async () => {
      await service.update(membro, TAREFA_ID, { completed: true });

      expect(board.moveTask).toHaveBeenCalledWith(membro, TAREFA_ID, {
        column_id: 'col-done',
        position: 0,
      });
    });

    it('grava completedAt mesmo quando não existe coluna isDone', async () => {
      prisma.taskColumn.findMany.mockResolvedValueOnce([
        { id: COLUNA_ID, isDone: false },
      ]);

      await service.update(membro, TAREFA_ID, { completed: true });

      expect(board.moveTask).not.toHaveBeenCalled();
      expect(prisma.task.update).toHaveBeenCalledWith({
        where: { id: TAREFA_ID },
        data: { completedAt: expect.any(Date) },
      });
    });

    it('move de volta para a primeira coluna aberta ao reabrir uma tarefa concluída', async () => {
      prisma.task.findFirst.mockResolvedValue(
        tarefa({
          columnId: 'col-done',
          completedAt: new Date('2026-12-16T10:00:00.000Z'),
        }),
      );

      await service.update(membro, TAREFA_ID, { completed: false });

      expect(board.moveTask).toHaveBeenCalledWith(membro, TAREFA_ID, {
        column_id: COLUNA_ID,
        position: 0,
      });
    });

    it('limpa completedAt quando reabre tarefa fora da coluna isDone', async () => {
      prisma.task.findFirst.mockResolvedValue(
        tarefa({
          columnId: COLUNA_ID,
          completedAt: new Date('2026-12-16T10:00:00.000Z'),
        }),
      );

      await service.update(membro, TAREFA_ID, { completed: false });

      expect(board.moveTask).not.toHaveBeenCalled();
      expect(prisma.task.update).toHaveBeenCalledWith({
        where: { id: TAREFA_ID },
        data: { completedAt: null },
      });
    });
  });
});
