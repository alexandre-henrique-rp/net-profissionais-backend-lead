import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { RealtimeEventsService } from '../realtime/realtime-events.service.js';
import { TaskAccessService } from './task-access.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const OUTRO_TENANT_ID = '99999999-9999-4999-8999-999999999999';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const VENDEDOR_ID = '33333333-3333-4333-8333-333333333333';
const SEM_ACESSO_ID = '44444444-4444-4444-8444-444444444444';
const INATIVO_ID = '55555555-5555-4555-8555-555555555555';
const DE_OUTRO_TENANT_ID = '66666666-6666-4666-8666-666666666666';

const admin: AuthUser = {
  userId: ADMIN_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-admin',
  role: 'ADMIN',
  operationalRole: 'ADMIN',
};

const vendedor: AuthUser = {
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

/** Pessoas que o mock de `user.findMany` devolve, respeitando o tenant. */
const PESSOAS = [
  {
    id: ADMIN_ID,
    tenantId: TENANT_ID,
    name: 'Admin',
    email: 'admin@empresa.test',
    status: 'ACTIVE',
  },
  {
    id: VENDEDOR_ID,
    tenantId: TENANT_ID,
    name: 'Vendedor',
    email: 'vendedor@empresa.test',
    status: 'ACTIVE',
  },
  {
    id: SEM_ACESSO_ID,
    tenantId: TENANT_ID,
    name: 'Sem acesso',
    email: 'sem-acesso@empresa.test',
    status: 'ACTIVE',
  },
  {
    id: INATIVO_ID,
    tenantId: TENANT_ID,
    name: 'Pendente',
    email: 'pendente@empresa.test',
    status: 'PENDING',
  },
  {
    id: DE_OUTRO_TENANT_ID,
    tenantId: OUTRO_TENANT_ID,
    name: 'De outra corporação',
    email: 'outra@empresa.test',
    status: 'ACTIVE',
  },
];

/** Acesso gravado, no formato que o `select` do serviço pede. */
function acessoDoVendedor() {
  return {
    createdAt: new Date('2026-12-15T10:00:00.000Z'),
    user: {
      id: VENDEDOR_ID,
      name: 'Vendedor',
      email: 'vendedor@empresa.test',
    },
    grantedBy: { id: ADMIN_ID, name: 'Admin' },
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

describe('TaskAccessService', () => {
  let prisma: {
    user: { findMany: ReturnType<typeof vi.fn> };
    taskAccess: {
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
    };
    taskPageMember: { deleteMany: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let tx: {
    taskPageMember: { deleteMany: ReturnType<typeof vi.fn> };
    taskAccess: { delete: ReturnType<typeof vi.fn> };
  };
  let service: TaskAccessService;

  beforeEach(() => {
    tx = {
      taskPageMember: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) },
      taskAccess: { delete: vi.fn().mockResolvedValue({}) },
    };

    prisma = {
      user: {
        findMany: vi.fn(
          async ({
            where,
          }: {
            where: { tenantId: string; id: { in: string[] }; status?: string };
          }) =>
            PESSOAS.filter(
              (pessoa) =>
                pessoa.tenantId === where.tenantId &&
                (where.id?.in ?? []).includes(pessoa.id) &&
                (where.status === undefined || pessoa.status === where.status),
            ).map((pessoa) => ({ id: pessoa.id })),
        ),
      },
      taskAccess: {
        // Só o vendedor tem linha em `TaskAccess` — o Admin tem acesso implícito.
        findFirst: vi.fn(async ({ where }: { where: { userId: string } }) =>
          where.userId === VENDEDOR_ID ? { id: 'acesso-1' } : null,
        ),
        findMany: vi.fn(async () => [acessoDoVendedor()]),
        upsert: vi.fn(async () => acessoDoVendedor()),
      },
      taskPageMember: { deleteMany: vi.fn() },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };

    service = new TaskAccessService(prisma as unknown as PrismaService);
  });

  describe('concessão e listagem', () => {
    it('concede acesso a pessoa ativa e lista quem tem @spec:AC-362', async () => {
      const concedido = await service.grant(admin, { user_id: VENDEDOR_ID });

      expect(prisma.taskAccess.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            tenantId_userId: { tenantId: TENANT_ID, userId: VENDEDOR_ID },
          },
          create: {
            tenantId: TENANT_ID,
            userId: VENDEDOR_ID,
            grantedById: ADMIN_ID,
          },
        }),
      );
      expect(concedido.user_id).toBe(VENDEDOR_ID);
      expect(concedido.granted_by).toEqual({ id: ADMIN_ID, name: 'Admin' });

      const lista = await service.list(admin);

      expect(prisma.taskAccess.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tenantId: TENANT_ID } }),
      );
      expect(lista).toHaveLength(1);
      expect(lista[0].email).toBe('vendedor@empresa.test');
    });

    it('conceder de novo não duplica @spec:AC-362', async () => {
      await service.grant(admin, { user_id: VENDEDOR_ID });
      await service.grant(admin, { user_id: VENDEDOR_ID });

      // A unicidade está no banco; o serviço usa `upsert` e nunca insere em duplicidade.
      expect(prisma.taskAccess.upsert).toHaveBeenCalledTimes(2);
      expect(prisma.taskAccess.upsert.mock.calls[1][0].update).toEqual({});
    });
  });

  describe('revogação', () => {
    it('revoga o acesso e remove os vínculos de membro @spec:AC-363', async () => {
      const resultado = await service.revoke(admin, VENDEDOR_ID);

      expect(tx.taskPageMember.deleteMany).toHaveBeenCalledWith({
        where: { userId: VENDEDOR_ID, page: { tenantId: TENANT_ID } },
      });
      expect(tx.taskAccess.delete).toHaveBeenCalledWith({
        where: { id: 'acesso-1' },
      });
      expect(resultado).toEqual({
        deleted: true,
        user_id: VENDEDOR_ID,
        memberships_removed: 2,
      });
    });

    it('recusa revogar quem não tem acesso @spec:AC-363', async () => {
      const erro = await catchBusinessError(
        service.revoke(admin, SEM_ACESSO_ID),
      );

      expect(erro.getStatus()).toBe(404);
      expect(erro.code).toBe('TASK_ACCESS_NOT_FOUND');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('recusas', () => {
    it('recusa quem não tem acesso ao módulo e quem não é Admin @spec:AC-364', async () => {
      const moduloErro = await catchBusinessError(
        service.assertModuleAccess(semAcesso),
      );
      const listarErro = await catchBusinessError(service.list(vendedor));
      const concederErro = await catchBusinessError(
        service.grant(vendedor, { user_id: SEM_ACESSO_ID }),
      );

      expect(moduloErro.getStatus()).toBe(403);
      expect(moduloErro.code).toBe('FORBIDDEN');
      expect(listarErro.getStatus()).toBe(403);
      expect(concederErro.getStatus()).toBe(403);
      expect(prisma.taskAccess.upsert).not.toHaveBeenCalled();
    });

    it('recusa conceder acesso a pessoa inativa ou de outra corporação @spec:AC-364', async () => {
      const inativo = await catchBusinessError(
        service.grant(admin, { user_id: INATIVO_ID }),
      );
      const outroTenant = await catchBusinessError(
        service.grant(admin, { user_id: DE_OUTRO_TENANT_ID }),
      );

      expect(inativo.getStatus()).toBe(422);
      expect(inativo.code).toBe('INVALID_USERS');
      expect(inativo.details).toEqual({ user_ids: [INATIVO_ID] });
      expect(outroTenant.getStatus()).toBe(422);
      expect(outroTenant.details).toEqual({ user_ids: [DE_OUTRO_TENANT_ID] });
      expect(prisma.taskAccess.upsert).not.toHaveBeenCalled();
    });
  });

  describe('acesso da própria pessoa', () => {
    it('diz se a pessoa tem acesso ao módulo @spec:AC-365', async () => {
      await expect(service.myAccess(vendedor)).resolves.toEqual({
        has_access: true,
      });
      await expect(service.myAccess(semAcesso)).resolves.toEqual({
        has_access: false,
      });
      await expect(service.myAccess(admin)).resolves.toEqual({
        has_access: true,
      });

      // O Admin não consulta o banco: o acesso dele é implícito.
      expect(prisma.taskAccess.findFirst).toHaveBeenCalledTimes(2);
    });

    it('publica tasks.changed em tempo real ao conceder ou revogar acesso', async () => {
      const realtime = { emit: vi.fn() };
      const comRealtime = new TaskAccessService(
        prisma as unknown as PrismaService,
        realtime as unknown as RealtimeEventsService,
      );

      await comRealtime.grant(admin, { user_id: SEM_ACESSO_ID });
      expect(realtime.emit).toHaveBeenCalledWith({
        tenantId: TENANT_ID,
        userId: SEM_ACESSO_ID,
        type: 'tasks.changed',
        payload: {
          scope: 'access',
          action: 'granted',
          user_id: SEM_ACESSO_ID,
        },
      });

      await comRealtime.revoke(admin, VENDEDOR_ID);
      expect(realtime.emit).toHaveBeenCalledWith({
        tenantId: TENANT_ID,
        userId: VENDEDOR_ID,
        type: 'tasks.changed',
        payload: {
          scope: 'access',
          action: 'revoked',
          user_id: VENDEDOR_ID,
        },
      });
    });
  });
});
