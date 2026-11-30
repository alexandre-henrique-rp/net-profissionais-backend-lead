import { BusinessException } from '../common/errors/business.exception.js';
import type { AuthUser } from '../common/auth/auth.types.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { StagesService } from './stages.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const OUTRO_USUARIO_ID = '33333333-3333-4333-8333-333333333333';
const PADRAO_ID = '44444444-4444-4444-8444-444444444444';
const PESSOAL_ID = '55555555-5555-4555-8555-555555555555';

const vendedor: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-vendedor',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

const administrador: AuthUser = {
  ...vendedor,
  userId: OUTRO_USUARIO_ID,
  sessionId: 'sess-admin',
  role: 'ADMIN',
  operationalRole: 'ADMIN',
};

/** Coluna canônica do padrão. */
function colunaPadrao(overrides: Record<string, unknown> = {}) {
  return {
    id: PADRAO_ID,
    tenantId: TENANT_ID,
    name: 'Prospecção',
    code: 'PROSPECCAO',
    position: 1,
    colorHex: '#4f46e5',
    isLostStage: false,
    ownerId: null,
    canonicalCode: 'PROSPECCAO',
    ...overrides,
  };
}

/** Coluna pessoal do vendedor. */
function colunaPessoal(overrides: Record<string, unknown> = {}) {
  return {
    id: PESSOAL_ID,
    tenantId: TENANT_ID,
    name: 'Minhas anotações',
    code: 'PROSPECCAO@222222222222',
    position: 6,
    colorHex: '#10b981',
    isLostStage: false,
    ownerId: USER_ID,
    canonicalCode: 'PROSPECCAO',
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

describe('StagesService', () => {
  let prisma: {
    stage: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    tenantLead: { count: ReturnType<typeof vi.fn>; updateMany: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let tx: {
    stage: { create: ReturnType<typeof vi.fn> };
    tenantLead: { updateMany: ReturnType<typeof vi.fn> };
  };
  let service: StagesService;
  /** Colunas que o mock devolve: pessoal do vendedor e padrão da corporação. */
  const mockStages = { pessoais: [] as unknown[], padrao: [] as unknown[] };

  beforeEach(() => {
    mockStages.pessoais = [];
    mockStages.padrao = [];
    tx = {
      stage: { create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'clone-1',
        ...data,
      })) },
      tenantLead: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    };

    prisma = {
      stage: {
        findMany: vi.fn().mockImplementation(
          async ({ where }: { where: Record<string, unknown> }) => {
            if (where.ownerId === USER_ID) return mockStages.pessoais;
            if (where.ownerId === null) return mockStages.padrao;
            return [];
          },
        ),
        findFirst: vi.fn().mockImplementation(
          async ({ where }: { where: Record<string, unknown> }) => {
            if (where.id === PADRAO_ID) return colunaPadrao();
            if (where.id === PESSOAL_ID) return colunaPessoal();
            if (where.ownerId === null && where.code === 'PROSPECCAO') {
              return colunaPadrao();
            }
            return null; // código livre
          },
        ),
        create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'nova-1',
          ...data,
        })),
        update: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
          id: PESSOAL_ID,
          ...data,
        })),
        delete: vi.fn().mockResolvedValue({}),
      },
      tenantLead: { count: vi.fn().mockResolvedValue(0), updateMany: vi.fn() },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };

    service = new StagesService(prisma as unknown as PrismaService);
  });

  describe('board do vendedor', () => {
    it('clona o padrão como colunas pessoais na primeira leitura @spec:AC-260', async () => {
      mockStages.pessoais = []; // ainda não tem board
      mockStages.padrao = [colunaPadrao()];

      const board = await service.board(vendedor);

      expect(tx.stage.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          tenantId: TENANT_ID,
          ownerId: USER_ID,
          name: 'Prospecção',
          canonicalCode: 'PROSPECCAO',
          code: expect.stringContaining('@'),
        }),
      });
      expect(board.personal).toHaveLength(1);
      expect(board.personal[0].is_personal).toBe(true);
      expect(board.pattern).toHaveLength(1);
      expect(board.pattern[0].is_personal).toBe(false);
    });

    it('não clona de novo quando o vendedor já tem board @spec:AC-260', async () => {
      mockStages.pessoais = [colunaPessoal()];
      mockStages.padrao = [colunaPadrao()];

      const board = await service.board(vendedor);

      expect(tx.stage.create).not.toHaveBeenCalled();
      expect(board.personal).toHaveLength(1);
    });

    it('migra para a coluna pessoal os cards que ainda estavam na canônica @spec:AC-260', async () => {
      mockStages.pessoais = [];
      mockStages.padrao = [colunaPadrao()];

      await service.board(vendedor);

      expect(tx.tenantLead.updateMany).toHaveBeenCalledWith({
        where: {
          tenantId: TENANT_ID,
          assignedUserId: USER_ID,
          stageId: PADRAO_ID,
        },
        data: { stageId: 'clone-1', version: { increment: 1 } },
      });
    });
  });

  describe('colunas pessoais', () => {
    it('cria uma coluna pessoal ancorada no padrão @spec:AC-256', async () => {
      mockStages.padrao = [colunaPadrao()];

      const criada = await service.create(vendedor, {
        name: 'Minhas anotações',
        color_hex: '#10b981',
        canonical_code: 'PROSPECCAO',
      });

      expect(prisma.stage.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          tenantId: TENANT_ID,
          ownerId: USER_ID,
          name: 'Minhas anotações',
          colorHex: '#10b981',
          canonicalCode: 'PROSPECCAO',
          isLostStage: false,
        }),
      });
      expect(criada.is_personal).toBe(true);
    });

    it('recusa âncora que não existe no padrão @spec:AC-256', async () => {

      const error = await catchBusinessError(
        service.create(vendedor, {
          name: 'Coleta',
          canonical_code: 'NAO_EXISTE',
        }),
      );

      expect(error.getStatus()).toBe(422);
      expect(error.code).toBe('CANONICAL_CODE_NOT_FOUND');
    });

    it('não deixa o vendedor mexer em coluna de outra pessoa @spec:AC-257', async () => {
      prisma.stage.findFirst.mockResolvedValue(
        colunaPessoal({ ownerId: OUTRO_USUARIO_ID }),
      );

      const erroEdicao = await catchBusinessError(
        service.update(vendedor, PESSOAL_ID, { name: 'Renomeada' }),
      );
      const erroExclusao = await catchBusinessError(
        service.remove(vendedor, PESSOAL_ID),
      );

      expect(erroEdicao.getStatus()).toBe(403);
      expect(erroEdicao.code).toBe('FORBIDDEN');
      expect(erroExclusao.getStatus()).toBe(403);
      expect(prisma.stage.update).not.toHaveBeenCalled();
      expect(prisma.stage.delete).not.toHaveBeenCalled();
    });

    it('não deixa o vendedor mexer na coluna do padrão @spec:AC-283', async () => {
      prisma.stage.findFirst.mockResolvedValue(colunaPadrao());

      const erroEdicao = await catchBusinessError(
        service.update(vendedor, PADRAO_ID, { name: 'Renomeada' }),
      );
      const erroExclusao = await catchBusinessError(
        service.remove(vendedor, PADRAO_ID),
      );

      expect(erroEdicao.getStatus()).toBe(403);
      expect(erroExclusao.getStatus()).toBe(403);
    });

    it('recusa excluir coluna que ainda tem card @spec:AC-258', async () => {
      prisma.stage.findFirst.mockResolvedValue(colunaPessoal());
      prisma.tenantLead.count.mockResolvedValue(3);

      const error = await catchBusinessError(service.remove(vendedor, PESSOAL_ID));

      expect(error.getStatus()).toBe(422);
      expect(error.code).toBe('STAGE_NOT_EMPTY');
      expect(error.message).toContain('3 cards');
      expect(prisma.stage.delete).not.toHaveBeenCalled();
    });

    it('exclui a coluna vazia do próprio board @spec:AC-284', async () => {
      prisma.stage.findFirst.mockResolvedValue(colunaPessoal());
      prisma.tenantLead.count.mockResolvedValue(0);

      const resultado = await service.remove(vendedor, PESSOAL_ID);

      expect(prisma.stage.delete).toHaveBeenCalledWith({ where: { id: PESSOAL_ID } });
      expect(resultado.deleted).toBe(true);
    });
  });

  describe('padrão da corporação', () => {
    it('o Administrador cria uma coluna do padrão com código canônico @spec:AC-259', async () => {
      mockStages.padrao = [colunaPadrao()];

      const criada = await service.createPattern(administrador, {
        name: 'Negociação',
        code: 'NEGOCIACAO',
        color_hex: '#0284c7',
        position: 5,
        is_lost_stage: false,
      });

      expect(prisma.stage.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          tenantId: TENANT_ID,
          ownerId: null,
          code: 'NEGOCIACAO',
          canonicalCode: 'NEGOCIACAO',
        }),
      });
      expect(criada.is_personal).toBe(false);
      expect(criada.canonical_code).toBe('NEGOCIACAO');
    });

    it('recusa código repetido no padrão @spec:AC-259', async () => {
      prisma.stage.findFirst.mockImplementation(
        async ({ where }: { where: Record<string, unknown> }) =>
          where.code === 'PROSPECCAO' ? colunaPadrao() : null,
      );

      const error = await catchBusinessError(
        service.createPattern(administrador, {
          name: 'Proposta',
          code: 'PROSPECCAO',
        }),
      );

      expect(error.getStatus()).toBe(409);
      expect(error.code).toBe('CODE_ALREADY_EXISTS');
    });

    it('não deixa o vendedor alterar o padrão @spec:AC-259', async () => {
      const erroCriacao = await catchBusinessError(
        service.createPattern(vendedor, { name: 'Negociação', code: 'NEGOCIACAO' }),
      );
      const erroEdicao = await catchBusinessError(
        service.updatePattern(vendedor, PADRAO_ID, { name: 'X' }),
      );

      expect(erroCriacao.getStatus()).toBe(403);
      expect(erroEdicao.getStatus()).toBe(403);
      expect(prisma.stage.create).not.toHaveBeenCalled();
    });

    it('identifica a coluna do padrão e protege a etapa de perda @spec:AC-283', async () => {
      mockStages.padrao = [colunaPadrao()];

      const padrao = await service.listPattern(TENANT_ID);

      expect(padrao[0].is_personal).toBe(false);
      expect(padrao[0].canonical_code).toBe('PROSPECCAO');

      prisma.stage.findFirst.mockResolvedValue(colunaPadrao({ isLostStage: true }));
      const erro = await catchBusinessError(
        service.removePattern(administrador, PADRAO_ID),
      );

      expect(erro.getStatus()).toBe(422);
      expect(erro.code).toBe('LOSS_STAGE_PROTECTED');
    });
  });
});
