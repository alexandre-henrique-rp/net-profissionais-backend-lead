import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { TaskCommentsService } from './task-comments.service.js';
import type { TaskPagesService } from './task-pages.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const PAGE_ID = '22222222-2222-4222-8222-222222222222';
const TAREFA_ID = '33333333-3333-4333-8333-333333333333';
const COMENTARIO_ID = '44444444-4444-4444-8444-444444444444';
const CRIADOR_ID = '55555555-5555-4555-8555-555555555555';
const RESPONSAVEL_ID = '66666666-6666-4666-8666-666666666666';
const PARTICIPANTE_ID = '77777777-7777-4777-8777-777777777777';
const SEM_VINCULO_ID = '88888888-8888-4888-8888-888888888888';
const ADMIN_ID = '99999999-9999-4999-8999-999999999999';

function sessao(
  userId: string,
  operationalRole: AuthUser['operationalRole'] = 'VENDEDOR',
): AuthUser {
  return {
    userId,
    tenantId: TENANT_ID,
    sessionId: `sess-${userId}`,
    role: operationalRole === 'ADMIN' ? 'ADMIN' : 'USUARIO',
    operationalRole,
  };
}

const criador = sessao(CRIADOR_ID);
const responsavel = sessao(RESPONSAVEL_ID);
const participante = sessao(PARTICIPANTE_ID);
const semVinculo = sessao(SEM_VINCULO_ID);
const admin = sessao(ADMIN_ID, 'ADMIN');

function tarefa(overrides: Record<string, unknown> = {}) {
  return {
    id: TAREFA_ID,
    pageId: PAGE_ID,
    createdById: CRIADOR_ID,
    assigneeId: RESPONSAVEL_ID,
    participants: [{ userId: PARTICIPANTE_ID }],
    ...overrides,
  };
}

function comentario(overrides: Record<string, unknown> = {}) {
  return {
    id: COMENTARIO_ID,
    taskId: TAREFA_ID,
    userId: CRIADOR_ID,
    authorName: 'Ana Vendedora',
    content: 'Cliente pediu para revisar os valores.',
    createdAt: new Date('2026-12-15T10:00:00.000Z'),
    updatedAt: new Date('2026-12-15T10:00:00.000Z'),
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

describe('TaskCommentsService', () => {
  let prisma: {
    task: { findFirst: ReturnType<typeof vi.fn> };
    taskComment: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    user: { findFirst: ReturnType<typeof vi.fn> };
  };
  let pages: { assertCanReadPage: ReturnType<typeof vi.fn> };
  let service: TaskCommentsService;

  beforeEach(() => {
    prisma = {
      task: { findFirst: vi.fn(async () => tarefa()) },
      taskComment: {
        findMany: vi.fn(async () => [comentario()]),
        findFirst: vi.fn(async () => comentario()),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          ...comentario(),
          ...data,
        })),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => ({
            ...comentario({ id: where.id }),
            ...data,
            updatedAt: new Date('2026-12-15T11:00:00.000Z'),
          }),
        ),
        delete: vi.fn(async () => ({})),
      },
      user: {
        findFirst: vi.fn(async () => ({ name: 'Ana Vendedora' })),
      },
    };

    pages = {
      assertCanReadPage: vi.fn(async () => ({
        id: PAGE_ID,
        name: 'Implantação',
        description: null,
      })),
    };

    service = new TaskCommentsService(
      prisma as unknown as PrismaService,
      pages as unknown as TaskPagesService,
    );
  });

  describe('publicação', () => {
    it('quem está vinculado publica com autor e data @spec:AC-389', async () => {
      const publicado = await service.create(criador, TAREFA_ID, {
        content: 'Cliente pediu para revisar os valores.',
      });

      expect(prisma.taskComment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            taskId: TAREFA_ID,
            userId: CRIADOR_ID,
            authorName: 'Ana Vendedora',
            content: 'Cliente pediu para revisar os valores.',
            views: { create: { userId: CRIADOR_ID } },
          },
        }),
      );
      expect(publicado.author_name).toBe('Ana Vendedora');
      expect(publicado.created_at).toBeInstanceOf(Date);

      await expect(
        service.create(responsavel, TAREFA_ID, { content: 'Ok' }),
      ).resolves.toBeTruthy();
      await expect(
        service.create(participante, TAREFA_ID, { content: 'Ok' }),
      ).resolves.toBeTruthy();
      await expect(
        service.create(admin, TAREFA_ID, { content: 'Ok' }),
      ).resolves.toBeTruthy();
    });

    it('membro da página que não está vinculado só lê @spec:AC-389', async () => {
      const erro = await catchBusinessError(
        service.create(semVinculo, TAREFA_ID, { content: 'Posso comentar?' }),
      );

      expect(erro.getStatus()).toBe(403);
      expect(erro.code).toBe('FORBIDDEN');
      expect(prisma.taskComment.create).not.toHaveBeenCalled();

      const lidos = await service.list(semVinculo, TAREFA_ID);

      expect(lidos).toHaveLength(1);
      expect(lidos[0].author_name).toBe('Ana Vendedora');
    });

    it('recusa tarefa inexistente @spec:AC-389', async () => {
      prisma.task.findFirst.mockResolvedValue(null);

      const erro = await catchBusinessError(
        service.create(criador, TAREFA_ID, { content: 'Ok' }),
      );

      expect(erro.getStatus()).toBe(404);
      expect(erro.code).toBe('TASK_NOT_FOUND');
    });
  });

  describe('edição e exclusão', () => {
    it('só quem escreveu ou o Administrador edita @spec:AC-390', async () => {
      const editado = await service.update(criador, TAREFA_ID, COMENTARIO_ID, {
        content: 'Cliente pediu para revisar até quinta.',
      });

      expect(prisma.taskComment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: COMENTARIO_ID },
          data: { content: 'Cliente pediu para revisar até quinta.' },
        }),
      );
      expect(editado.updated_at).toEqual(new Date('2026-12-15T11:00:00.000Z'));

      await expect(
        service.update(admin, TAREFA_ID, COMENTARIO_ID, { content: 'Ajuste' }),
      ).resolves.toBeTruthy();

      const erro = await catchBusinessError(
        service.update(semVinculo, TAREFA_ID, COMENTARIO_ID, { content: 'X' }),
      );

      expect(erro.getStatus()).toBe(403);
      expect(erro.code).toBe('FORBIDDEN');
    });

    it('só quem escreveu ou o Administrador exclui @spec:AC-390', async () => {
      const removido = await service.remove(criador, TAREFA_ID, COMENTARIO_ID);

      expect(prisma.taskComment.delete).toHaveBeenCalledWith({
        where: { id: COMENTARIO_ID },
      });
      expect(removido).toEqual({ deleted: true, id: COMENTARIO_ID });

      await expect(
        service.remove(admin, TAREFA_ID, COMENTARIO_ID),
      ).resolves.toBeTruthy();

      const erro = await catchBusinessError(
        service.remove(participante, TAREFA_ID, COMENTARIO_ID),
      );

      expect(erro.getStatus()).toBe(403);
    });

    it('recusa comentário que não é desta tarefa @spec:AC-390', async () => {
      prisma.taskComment.findFirst.mockResolvedValue(null);

      const erro = await catchBusinessError(
        service.remove(criador, TAREFA_ID, COMENTARIO_ID),
      );

      expect(erro.getStatus()).toBe(404);
      expect(erro.code).toBe('TASK_COMMENT_NOT_FOUND');
    });
  });

  describe('visualizações por comentário', () => {
    it('registra visualizações independentes por comentário (ex.: 1 com autor+3 vendedores e 2 com autor+1 vendedor)', async () => {
      const C1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const C2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const C3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
      const createMany = vi.fn(async () => ({ count: 2 }));
      (
        prisma as unknown as {
          taskCommentView: { createMany: typeof createMany };
        }
      ).taskCommentView = { createMany };

      const comentariosComViews = [
        {
          id: C1,
          taskId: TAREFA_ID,
          userId: CRIADOR_ID,
          authorName: 'Ana Vendedora',
          content: 'Comentário 1',
          createdAt: new Date('2026-12-29T10:00:00.000Z'),
          updatedAt: new Date('2026-12-29T10:00:00.000Z'),
          views: [
            {
              viewedAt: new Date('2026-12-29T10:00:00.000Z'),
              user: { id: CRIADOR_ID, name: 'Ana Vendedora' },
            },
            {
              viewedAt: new Date('2026-12-29T10:05:00.000Z'),
              user: { id: 'v1', name: 'Vendedor 1' },
            },
            {
              viewedAt: new Date('2026-12-29T10:06:00.000Z'),
              user: { id: 'v2', name: 'Vendedor 2' },
            },
            {
              viewedAt: new Date('2026-12-29T10:07:00.000Z'),
              user: { id: 'v3', name: 'Vendedor 3' },
            },
          ],
        },
        {
          id: C2,
          taskId: TAREFA_ID,
          userId: CRIADOR_ID,
          authorName: 'Ana Vendedora',
          content: 'Comentário 2',
          createdAt: new Date('2026-12-29T11:00:00.000Z'),
          updatedAt: new Date('2026-12-29T11:00:00.000Z'),
          views: [
            {
              viewedAt: new Date('2026-12-29T11:00:00.000Z'),
              user: { id: CRIADOR_ID, name: 'Ana Vendedora' },
            },
            {
              viewedAt: new Date('2026-12-29T11:05:00.000Z'),
              user: { id: 'v1', name: 'Vendedor 1' },
            },
          ],
        },
        {
          id: C3,
          taskId: TAREFA_ID,
          userId: CRIADOR_ID,
          authorName: 'Ana Vendedora',
          content: 'Comentário 3',
          createdAt: new Date('2026-12-29T12:00:00.000Z'),
          updatedAt: new Date('2026-12-29T12:00:00.000Z'),
          views: [
            {
              viewedAt: new Date('2026-12-29T12:00:00.000Z'),
              user: { id: CRIADOR_ID, name: 'Ana Vendedora' },
            },
            {
              viewedAt: new Date('2026-12-29T12:05:00.000Z'),
              user: { id: 'v1', name: 'Vendedor 1' },
            },
          ],
        },
      ];

      prisma.taskComment.findMany.mockResolvedValue(comentariosComViews);

      const resultado = await service.markViewed(responsavel, TAREFA_ID, {
        comment_ids: [C1, C2, C3],
      });

      expect(createMany).toHaveBeenCalledWith({
        data: expect.arrayContaining([
          expect.objectContaining({ commentId: C1, userId: responsavel.userId }),
          expect.objectContaining({ commentId: C2, userId: responsavel.userId }),
          expect.objectContaining({ commentId: C3, userId: responsavel.userId }),
        ]),
        skipDuplicates: true,
      });
      expect(resultado[0].views).toHaveLength(4);
      expect(resultado[1].views).toHaveLength(2);
      expect(resultado[2].views).toHaveLength(2);
    });
  });
});
