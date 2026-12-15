import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { TaskLabelsService } from './task-labels.service.js';
import type { TaskPagesService } from './task-pages.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const PAGE_ID = '33333333-3333-4333-8333-333333333333';
const LABEL_ID = '44444444-4444-4444-8444-444444444444';
const OUTRA_LABEL_ID = '55555555-5555-4555-8555-555555555555';

const membro: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-membro',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

function etiqueta(overrides: Record<string, unknown> = {}) {
  return {
    id: LABEL_ID,
    pageId: PAGE_ID,
    name: 'Urgente',
    colorHex: '#ef4444',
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

describe('TaskLabelsService', () => {
  let prisma: {
    taskLabel: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
  };
  let pages: { assertCanReadPage: ReturnType<typeof vi.fn> };
  let service: TaskLabelsService;

  beforeEach(() => {
    prisma = {
      taskLabel: {
        findMany: vi.fn(async () => [
          etiqueta(),
          etiqueta({ id: OUTRA_LABEL_ID, name: 'Baixa prioridade' }),
        ]),
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where: { id?: string; name?: string; pageId?: string };
          }) => {
            if (where.id === LABEL_ID) return etiqueta();
            if (where.name === 'Urgente') return etiqueta();
            if (where.name === 'Baixa prioridade') {
              return etiqueta({ id: OUTRA_LABEL_ID, name: 'Baixa prioridade' });
            }

            return null;
          },
        ),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          ...etiqueta(),
          ...data,
        })),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => ({ ...etiqueta({ id: where.id }), ...data }),
        ),
        delete: vi.fn(async () => ({})),
      },
    };

    pages = {
      assertCanReadPage: vi.fn(async () => ({
        id: PAGE_ID,
        name: 'Implantação',
        description: null,
      })),
    };

    service = new TaskLabelsService(
      prisma as unknown as PrismaService,
      pages as unknown as TaskPagesService,
    );
  });

  it('lista as etiquetas da página por nome @spec:AC-384', async () => {
    const etiquetas = await service.list(membro, PAGE_ID);

    expect(etiquetas).toEqual([
      {
        id: LABEL_ID,
        page_id: PAGE_ID,
        name: 'Urgente',
        color_hex: '#ef4444',
      },
      {
        id: OUTRA_LABEL_ID,
        page_id: PAGE_ID,
        name: 'Baixa prioridade',
        color_hex: '#ef4444',
      },
    ]);
  });

  it('cria a etiqueta e recusa nome repetido na página @spec:AC-384', async () => {
    const criada = await service.create(membro, PAGE_ID, {
      name: 'Revisão',
      color_hex: '#2563eb',
    });

    expect(prisma.taskLabel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { pageId: PAGE_ID, name: 'Revisão', colorHex: '#2563eb' },
      }),
    );
    expect(criada.name).toBe('Revisão');

    const erro = await catchBusinessError(
      service.create(membro, PAGE_ID, {
        name: 'Urgente',
        color_hex: '#ef4444',
      }),
    );

    expect(erro.getStatus()).toBe(409);
    expect(erro.code).toBe('TASK_LABEL_NAME_IN_USE');
  });

  it('renomeia e troca a cor, e recusa nome já usado @spec:AC-384', async () => {
    const atualizada = await service.update(membro, LABEL_ID, {
      name: 'Crítico',
      color_hex: '#f97316',
    });

    expect(atualizada.name).toBe('Crítico');
    expect(atualizada.color_hex).toBe('#f97316');

    const erro = await catchBusinessError(
      service.update(membro, LABEL_ID, { name: 'Baixa prioridade' }),
    );

    expect(erro.getStatus()).toBe(409);
    expect(erro.code).toBe('TASK_LABEL_NAME_IN_USE');
  });

  it('exclui a etiqueta e recusa etiqueta inexistente @spec:AC-384', async () => {
    const removida = await service.remove(membro, LABEL_ID);

    expect(prisma.taskLabel.delete).toHaveBeenCalledWith({
      where: { id: LABEL_ID },
    });
    expect(removida).toEqual({ deleted: true, id: LABEL_ID });

    const erro = await catchBusinessError(service.remove(membro, 'nao-e-uuid'));

    expect(erro.getStatus()).toBe(404);
    expect(erro.code).toBe('TASK_LABEL_NOT_FOUND');
  });
});
