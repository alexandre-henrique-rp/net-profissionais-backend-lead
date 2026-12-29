import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { TaskPagesService } from './task-pages.service.js';
import { TaskViewsService } from './task-views.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const PAGE_ID = '33333333-3333-4333-8333-333333333333';
const TAREFA_ID = '44444444-4444-4444-8444-444444444444';

const membro: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-membro',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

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

describe('TaskViewsService', () => {
  let prisma: {
    task: { findFirst: ReturnType<typeof vi.fn> };
    taskView: {
      upsert: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
    };
  };
  let pages: { assertCanReadPage: ReturnType<typeof vi.fn> };
  let service: TaskViewsService;

  beforeEach(() => {
    prisma = {
      task: {
        findFirst: vi.fn(async () => ({ id: TAREFA_ID, pageId: PAGE_ID })),
      },
      taskView: {
        upsert: vi.fn(async () => ({
          firstViewedAt: new Date('2026-12-15T10:00:00.000Z'),
          lastViewedAt: new Date('2026-12-15T10:00:00.000Z'),
        })),
        findMany: vi.fn(async () => [
          {
            firstViewedAt: new Date('2026-12-15T10:00:00.000Z'),
            lastViewedAt: new Date('2026-12-15T14:00:00.000Z'),
            user: { id: USER_ID, name: 'Ana Vendedora' },
          },
          {
            firstViewedAt: new Date('2026-12-14T09:00:00.000Z'),
            lastViewedAt: new Date('2026-12-14T09:00:00.000Z'),
            user: { id: 'outro', name: 'Carlos Dias' },
          },
        ]),
      },
    };

    pages = {
      assertCanReadPage: vi.fn(async () => ({
        id: PAGE_ID,
        name: 'Implantação',
        description: null,
      })),
    };

    service = new TaskViewsService(
      prisma as unknown as PrismaService,
      pages as unknown as TaskPagesService,
    );
  });

  it('registra a visualização sem apagar a primeira vez @spec:AC-391', async () => {
    const registrada = await service.register(membro, TAREFA_ID);

    expect(prisma.taskView.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          taskId_userId: { taskId: TAREFA_ID, userId: USER_ID },
        },
        update: { lastViewedAt: expect.any(Date) },
        create: {
          taskId: TAREFA_ID,
          userId: USER_ID,
          firstViewedAt: expect.any(Date),
          lastViewedAt: expect.any(Date),
        },
      }),
    );
    expect(registrada.task_id).toBe(TAREFA_ID);
    expect(registrada.first_viewed_at).toBeInstanceOf(Date);
  });

  it('lista quem já abriu, da visualização mais recente para a mais antiga @spec:AC-391', async () => {
    const visualizacoes = await service.list(membro, TAREFA_ID);

    expect(visualizacoes).toEqual([
      {
        user_id: USER_ID,
        name: 'Ana Vendedora',
        avatar_url: null,
        first_viewed_at: new Date('2026-12-15T10:00:00.000Z'),
        last_viewed_at: new Date('2026-12-15T14:00:00.000Z'),
      },
      {
        user_id: 'outro',
        name: 'Carlos Dias',
        avatar_url: null,
        first_viewed_at: new Date('2026-12-14T09:00:00.000Z'),
        last_viewed_at: new Date('2026-12-14T09:00:00.000Z'),
      },
    ]);
  });

  it('recusa tarefa inexistente e id malformado @spec:AC-391', async () => {
    prisma.task.findFirst.mockResolvedValue(null);

    const inexistente = await catchBusinessError(
      service.register(membro, TAREFA_ID),
    );
    const malformado = await catchBusinessError(
      service.register(membro, 'nao-e-uuid'),
    );

    expect(inexistente.getStatus()).toBe(404);
    expect(inexistente.code).toBe('TASK_NOT_FOUND');
    expect(malformado.getStatus()).toBe(404);
    expect(prisma.taskView.upsert).not.toHaveBeenCalled();
  });
});
