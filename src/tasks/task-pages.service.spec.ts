import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { RealtimeEventsService } from '../realtime/realtime-events.service.js';
import { TaskAccessService } from './task-access.service.js';
import { TaskPagesService } from './task-pages.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const OUTRO_TENANT_ID = '99999999-9999-4999-8999-999999999999';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const VENDEDOR_ID = '33333333-3333-4333-8333-333333333333';
const SEM_ACESSO_ID = '44444444-4444-4444-8444-444444444444';
const INATIVO_ID = '55555555-5555-4555-8555-555555555555';
const DE_OUTRO_TENANT_ID = '66666666-6666-4666-8666-666666666666';
const NAO_MEMBRO_ID = '77777777-7777-4777-8777-777777777777';
const PAGE_ID = '88888888-8888-4888-8888-888888888888';
const PAGE_2_ID = '91919191-9191-4919-8919-919191919191';
const PAGE_OUTRO_TENANT_ID = '92929292-9292-4929-8929-929292929292';
const PAGE_DELETED_AT = new Date('2026-12-16T10:00:00.000Z');

const admin: AuthUser = {
  userId: ADMIN_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-admin',
  role: 'ADMIN',
  operationalRole: 'ADMIN',
};

const membro: AuthUser = {
  userId: VENDEDOR_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-vendedor',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

const semAcesso: AuthUser = {
  userId: SEM_ACESSO_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-sem-acesso',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

/** Tem acesso ao módulo, mas não é membro da página `PAGE_ID`. */
const naoMembro: AuthUser = {
  userId: NAO_MEMBRO_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-nao-membro',
  role: 'USUARIO',
  operationalRole: 'CAPTADOR',
};

/** Pessoas que o mock de `user.findMany` devolve, respeitando o tenant. */
const PESSOAS = [
  {
    id: ADMIN_ID,
    tenantId: TENANT_ID,
    name: 'Admin',
    email: 'admin@empresa.test',
    status: 'ACTIVE',
    operationalRole: 'ADMIN',
  },
  {
    id: VENDEDOR_ID,
    tenantId: TENANT_ID,
    name: 'Vendedor',
    email: 'vendedor@empresa.test',
    status: 'ACTIVE',
    operationalRole: 'VENDEDOR',
  },
  {
    id: SEM_ACESSO_ID,
    tenantId: TENANT_ID,
    name: 'Sem acesso',
    email: 'sem-acesso@empresa.test',
    status: 'ACTIVE',
    operationalRole: 'VENDEDOR',
  },
  {
    id: INATIVO_ID,
    tenantId: TENANT_ID,
    name: 'Pendente',
    email: 'pendente@empresa.test',
    status: 'PENDING',
    operationalRole: 'VENDEDOR',
  },
  {
    id: DE_OUTRO_TENANT_ID,
    tenantId: OUTRO_TENANT_ID,
    name: 'De outra corporação',
    email: 'outra@empresa.test',
    status: 'ACTIVE',
    operationalRole: 'VENDEDOR',
  },
  {
    id: NAO_MEMBRO_ID,
    tenantId: TENANT_ID,
    name: 'Captador',
    email: 'captador@empresa.test',
    status: 'ACTIVE',
    operationalRole: 'CAPTADOR',
  },
];

/** Quem já tem linha em `TaskAccess` (o Admin tem acesso implícito). */
const COM_ACESSO = [VENDEDOR_ID, NAO_MEMBRO_ID];

/** Página como o `select` do serviço devolve. */
function pagina(overrides: Record<string, unknown> = {}) {
  return {
    id: PAGE_ID,
    tenantId: TENANT_ID,
    name: 'Implantação',
    description: null,
    position: 0,
    archivedAt: null,
    createdAt: new Date('2026-12-15T10:00:00.000Z'),
    createdBy: { id: ADMIN_ID, name: 'Admin' },
    _count: { members: 2 },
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

describe('TaskPagesService', () => {
  let prisma: {
    user: { findMany: ReturnType<typeof vi.fn> };
    taskAccess: {
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      createMany: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
    taskPage: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
    };
    taskColumn: {
      updateMany: ReturnType<typeof vi.fn>;
    };
    task: {
      updateMany: ReturnType<typeof vi.fn>;
    };
    taskPageMember: {
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      createMany: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
  };
  let service: TaskPagesService;

  beforeEach(() => {
    prisma = {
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
      taskAccess: {
        findFirst: vi.fn(async ({ where }: { where: { userId: string } }) =>
          COM_ACESSO.includes(where.userId) ? { id: 'acesso-1' } : null,
        ),
        findMany: vi.fn(
          async ({ where }: { where: { userId: { in: string[] } } }) =>
            (where.userId?.in ?? [])
              .filter((userId) => COM_ACESSO.includes(userId))
              .map((userId) => ({ userId })),
        ),
        createMany: vi.fn(async () => ({ count: 1 })),
      },
      $transaction: vi.fn(
        async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma),
      ),
      taskPage: {
        // Com filtro de membro, devolve só a página de que a pessoa participa.
        findMany: vi.fn(
          async ({
            where,
          }: {
            where: { members?: { some: { userId: string } } };
          }) =>
            where.members
              ? [pagina()]
              : [
                  pagina(),
                  pagina({ id: PAGE_2_ID, name: 'Outro projeto', position: 1 }),
                ],
        ),
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where: {
              id: string;
              tenantId: string;
              deletedAt?: unknown;
            };
          }) => {
            const alvo =
              where.id === PAGE_OUTRO_TENANT_ID
                ? pagina({
                    id: PAGE_OUTRO_TENANT_ID,
                    tenantId: OUTRO_TENANT_ID,
                  })
                : pagina({ id: where.id });

            if (alvo.tenantId !== where.tenantId) {
              return null;
            }

            return {
              id: alvo.id,
              deletedAt:
                typeof where.deletedAt === 'object' && where.deletedAt !== null
                  ? PAGE_DELETED_AT
                  : null,
            };
          },
        ),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          ...pagina(),
          ...data,
          createdBy: { id: ADMIN_ID, name: 'Admin' },
          _count: { members: 0 },
        })),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => ({ ...pagina({ id: where.id }), ...data }),
        ),
        delete: vi.fn(async () => ({})),
        aggregate: vi.fn(async () => ({ _max: { position: 2 } })),
      },
      taskColumn: {
        updateMany: vi.fn(async () => ({ count: 3 })),
      },
      task: {
        updateMany: vi.fn(async () => ({ count: 2 })),
      },
      taskPageMember: {
        findFirst: vi.fn(
          async ({ where }: { where: { pageId: string; userId: string } }) =>
            where.userId === VENDEDOR_ID && where.pageId === PAGE_ID
              ? { id: 'vinculo-1' }
              : null,
        ),
        findMany: vi.fn(async () => [
          {
            createdAt: new Date('2026-12-15T10:05:00.000Z'),
            user: {
              id: VENDEDOR_ID,
              name: 'Vendedor',
              email: 'vendedor@empresa.test',
            },
          },
        ]),
        createMany: vi.fn(async () => ({ count: 1 })),
        deleteMany: vi.fn(async ({ where }: { where: { userId: string } }) => ({
          count: where.userId === VENDEDOR_ID ? 1 : 0,
        })),
      },
    };

    const cliente = prisma as unknown as PrismaService;
    service = new TaskPagesService(cliente, new TaskAccessService(cliente));
  });

  describe('páginas', () => {
    it('cria a página no fim da ordem e deixa o Admin editar e excluir @spec:AC-366', async () => {
      const criada = await service.create(admin, { name: 'Implantação' });

      expect(prisma.taskPage.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            tenantId: TENANT_ID,
            name: 'Implantação',
            description: null,
            position: 3,
            createdById: ADMIN_ID,
          },
        }),
      );
      expect(criada.members_count).toBe(0);

      const renomeada = await service.update(admin, PAGE_ID, {
        name: 'Implantação 2027',
        description: '',
      });

      expect(prisma.taskPage.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: PAGE_ID },
          data: { name: 'Implantação 2027', description: null },
        }),
      );
      expect(renomeada.name).toBe('Implantação 2027');

      const removida = await service.remove(admin, PAGE_ID);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.task.updateMany).toHaveBeenCalledWith({
        where: { pageId: PAGE_ID, tenantId: TENANT_ID, deletedAt: null },
        data: { deletedAt: expect.any(Date) },
      });
      expect(prisma.taskColumn.updateMany).toHaveBeenCalledWith({
        where: { pageId: PAGE_ID, deletedAt: null },
        data: { deletedAt: expect.any(Date) },
      });
      expect(prisma.taskPage.update).toHaveBeenCalledWith({
        where: { id: PAGE_ID },
        data: { deletedAt: expect.any(Date) },
      });

      const taskDeletedAt = prisma.task.updateMany.mock.calls[0][0].data
        .deletedAt as Date;
      const columnDeletedAt = prisma.taskColumn.updateMany.mock.calls[0][0].data
        .deletedAt as Date;
      const pageDeletedAt = prisma.taskPage.update.mock.calls.at(-1)?.[0].data
        .deletedAt as Date;

      expect(taskDeletedAt).toBe(pageDeletedAt);
      expect(columnDeletedAt).toBe(pageDeletedAt);
      expect(removida).toEqual({ deleted: true, id: PAGE_ID });
    });

    it('recusa criar, editar e excluir página para quem não é Admin @spec:AC-366', async () => {
      const criar = await catchBusinessError(
        service.create(membro, { name: 'Minha página' }),
      );
      const editar = await catchBusinessError(
        service.update(membro, PAGE_ID, { name: 'Renomeada' }),
      );
      const excluir = await catchBusinessError(service.remove(membro, PAGE_ID));

      expect(criar.getStatus()).toBe(403);
      expect(editar.getStatus()).toBe(403);
      expect(editar.code).toBe('FORBIDDEN');
      expect(excluir.getStatus()).toBe(403);
      expect(prisma.taskPage.create).not.toHaveBeenCalled();
      expect(prisma.taskPage.update).not.toHaveBeenCalled();
      expect(prisma.taskPage.delete).not.toHaveBeenCalled();
      expect(prisma.taskColumn.updateMany).not.toHaveBeenCalled();
      expect(prisma.task.updateMany).not.toHaveBeenCalled();
    });

    it('mostra ao Admin todas as páginas e à pessoa só as de que é membro @spec:AC-367', async () => {
      const todas = await service.list(admin);
      const minhas = await service.list(membro);

      expect(prisma.taskPage.findMany).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: { tenantId: TENANT_ID, deletedAt: null },
        }),
      );
      expect(prisma.taskPage.findMany).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: {
            tenantId: TENANT_ID,
            deletedAt: null,
            members: { some: { userId: VENDEDOR_ID } },
          },
        }),
      );
      expect(todas).toHaveLength(2);
      expect(minhas).toHaveLength(1);
    });

    it('recusa listar páginas para quem não tem acesso ao módulo @spec:AC-367', async () => {
      const erro = await catchBusinessError(service.list(semAcesso));

      expect(erro.getStatus()).toBe(403);
      expect(erro.code).toBe('FORBIDDEN');
      expect(prisma.taskPage.findMany).not.toHaveBeenCalled();
    });
  });

  describe('leitura dos membros', () => {
    it('responde 404 para página de outra corporação e 403 para não membro @spec:AC-368', async () => {
      const outraCorporacao = await catchBusinessError(
        service.listMembers(membro, PAGE_OUTRO_TENANT_ID),
      );
      const naoEhMembro = await catchBusinessError(
        service.listMembers(naoMembro, PAGE_ID),
      );

      expect(outraCorporacao.getStatus()).toBe(404);
      expect(outraCorporacao.code).toBe('TASK_PAGE_NOT_FOUND');
      expect(naoEhMembro.getStatus()).toBe(403);
      expect(naoEhMembro.code).toBe('FORBIDDEN');
    });
  });

  describe('membros', () => {
    it('deixa o Admin escolher os membros e o membro ler a lista @spec:AC-369', async () => {
      const membros = await service.addMembers(admin, PAGE_ID, {
        user_ids: [VENDEDOR_ID],
      });

      expect(prisma.taskAccess.createMany).toHaveBeenCalledWith({
        data: [
          {
            tenantId: TENANT_ID,
            userId: VENDEDOR_ID,
            grantedById: ADMIN_ID,
          },
        ],
        skipDuplicates: true,
      });
      expect(prisma.taskPageMember.createMany).toHaveBeenCalledWith({
        data: [{ pageId: PAGE_ID, userId: VENDEDOR_ID }],
        skipDuplicates: true,
      });
      expect(membros).toEqual([
        {
          user_id: VENDEDOR_ID,
          name: 'Vendedor',
          email: 'vendedor@empresa.test',
          added_at: new Date('2026-12-15T10:05:00.000Z'),
        },
      ]);

      const leitura = await service.listMembers(membro, PAGE_ID);
      expect(leitura).toHaveLength(1);

      const removido = await service.removeMember(admin, PAGE_ID, VENDEDOR_ID);

      expect(prisma.taskPageMember.deleteMany).toHaveBeenCalledWith({
        where: { pageId: PAGE_ID, userId: VENDEDOR_ID },
      });
      expect(removido).toEqual({
        deleted: true,
        page_id: PAGE_ID,
        user_id: VENDEDOR_ID,
      });
    });

    it('libera acesso ao módulo automaticamente para colaborador ativo sem acesso prévio @spec:AC-369', async () => {
      await service.addMembers(admin, PAGE_ID, {
        user_ids: [SEM_ACESSO_ID, ADMIN_ID],
      });

      expect(prisma.taskAccess.createMany).toHaveBeenCalledWith({
        data: [
          {
            tenantId: TENANT_ID,
            userId: SEM_ACESSO_ID,
            grantedById: ADMIN_ID,
          },
        ],
        skipDuplicates: true,
      });
      expect(prisma.taskPageMember.createMany).toHaveBeenCalledWith({
        data: [
          { pageId: PAGE_ID, userId: SEM_ACESSO_ID },
          { pageId: PAGE_ID, userId: ADMIN_ID },
        ],
        skipDuplicates: true,
      });
    });

    it('não grava acesso redundante ao adicionar apenas Administrador @spec:AC-369', async () => {
      await service.addMembers(admin, PAGE_ID, { user_ids: [ADMIN_ID] });

      expect(prisma.taskAccess.createMany).not.toHaveBeenCalled();
      expect(prisma.taskPageMember.createMany).toHaveBeenCalledWith({
        data: [{ pageId: PAGE_ID, userId: ADMIN_ID }],
        skipDuplicates: true,
      });
    });

    it('recusa membro inativo ou de outra corporação @spec:AC-369', async () => {
      const inativoErro = await catchBusinessError(
        service.addMembers(admin, PAGE_ID, { user_ids: [INATIVO_ID] }),
      );
      const outroTenantErro = await catchBusinessError(
        service.addMembers(admin, PAGE_ID, { user_ids: [DE_OUTRO_TENANT_ID] }),
      );

      expect(inativoErro.getStatus()).toBe(422);
      expect(inativoErro.code).toBe('INVALID_USERS');
      expect(inativoErro.details).toEqual({ user_ids: [INATIVO_ID] });
      expect(outroTenantErro.getStatus()).toBe(422);
      expect(outroTenantErro.code).toBe('INVALID_USERS');
      expect(outroTenantErro.details).toEqual({
        user_ids: [DE_OUTRO_TENANT_ID],
      });
      expect(prisma.taskAccess.createMany).not.toHaveBeenCalled();
      expect(prisma.taskPageMember.createMany).not.toHaveBeenCalled();
    });

    it('recusa quem não é Admin e quem não é membro na remoção @spec:AC-369', async () => {
      const adicionar = await catchBusinessError(
        service.addMembers(membro, PAGE_ID, { user_ids: [VENDEDOR_ID] }),
      );
      const remover = await catchBusinessError(
        service.removeMember(membro, PAGE_ID, VENDEDOR_ID),
      );
      const inexistente = await catchBusinessError(
        service.removeMember(admin, PAGE_ID, NAO_MEMBRO_ID),
      );

      expect(adicionar.getStatus()).toBe(403);
      expect(remover.getStatus()).toBe(403);
      expect(inexistente.getStatus()).toBe(404);
      expect(inexistente.code).toBe('TASK_PAGE_MEMBER_NOT_FOUND');
    });
  });

  describe('exclusão lógica', () => {
    it('página excluída volta no restaurar, com colunas, tarefas e etiquetas @spec:AC-424', async () => {
      const restaurada = await service.restore(admin, PAGE_ID);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.taskPage.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: PAGE_ID },
          data: { deletedAt: null },
        }),
      );
      expect(prisma.taskColumn.updateMany).toHaveBeenCalledWith({
        where: { pageId: PAGE_ID, deletedAt: PAGE_DELETED_AT },
        data: { deletedAt: null },
      });
      expect(prisma.task.updateMany).toHaveBeenCalledWith({
        where: {
          pageId: PAGE_ID,
          tenantId: TENANT_ID,
          deletedAt: PAGE_DELETED_AT,
        },
        data: { deletedAt: null },
      });
      expect(restaurada.id).toBe(PAGE_ID);
    });

    it('só o Administrador restaura a página @spec:AC-426', async () => {
      const erro = await catchBusinessError(service.restore(membro, PAGE_ID));

      expect(erro.getStatus()).toBe(403);
      expect(erro.code).toBe('FORBIDDEN');
    });
  });

  describe('tempo real', () => {
    it('publica tasks.changed ao criar, editar, excluir, restaurar e alterar membros da página', async () => {
      const realtime = { emit: vi.fn() };
      const cliente = prisma as unknown as PrismaService;
      const comRealtime = new TaskPagesService(
        cliente,
        new TaskAccessService(cliente),
        realtime as unknown as RealtimeEventsService,
      );

      await comRealtime.create(admin, { name: 'Suporte' });
      await comRealtime.update(admin, PAGE_ID, { name: 'Suporte N2' });
      await comRealtime.remove(admin, PAGE_ID);
      await comRealtime.restore(admin, PAGE_ID);
      await comRealtime.addMembers(admin, PAGE_ID, {
        user_ids: [NAO_MEMBRO_ID],
      });
      await comRealtime.removeMember(admin, PAGE_ID, VENDEDOR_ID);

      expect(realtime.emit).toHaveBeenNthCalledWith(1, {
        tenantId: TENANT_ID,
        type: 'tasks.changed',
        payload: { scope: 'pages', action: 'created', page_id: PAGE_ID },
      });
      expect(realtime.emit).toHaveBeenNthCalledWith(2, {
        tenantId: TENANT_ID,
        type: 'tasks.changed',
        payload: { scope: 'pages', action: 'updated', page_id: PAGE_ID },
      });
      expect(realtime.emit).toHaveBeenNthCalledWith(3, {
        tenantId: TENANT_ID,
        type: 'tasks.changed',
        payload: { scope: 'pages', action: 'deleted', page_id: PAGE_ID },
      });
      expect(realtime.emit).toHaveBeenNthCalledWith(4, {
        tenantId: TENANT_ID,
        type: 'tasks.changed',
        payload: { scope: 'pages', action: 'restored', page_id: PAGE_ID },
      });
      expect(realtime.emit).toHaveBeenNthCalledWith(5, {
        tenantId: TENANT_ID,
        type: 'tasks.changed',
        payload: {
          scope: 'members',
          action: 'added',
          page_id: PAGE_ID,
          user_ids: [NAO_MEMBRO_ID],
        },
      });
      expect(realtime.emit).toHaveBeenNthCalledWith(6, {
        tenantId: TENANT_ID,
        type: 'tasks.changed',
        payload: {
          scope: 'members',
          action: 'removed',
          page_id: PAGE_ID,
          user_id: VENDEDOR_ID,
        },
      });
    });
  });
});
