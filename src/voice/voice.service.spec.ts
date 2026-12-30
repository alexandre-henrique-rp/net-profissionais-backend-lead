import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { VoiceService } from './voice.service.js';

const USER: AuthUser = {
  userId: '11111111-1111-4111-8111-111111111111',
  tenantId: 'tenant-1',
  email: 'vendedor@np.test',
  name: 'Vendedor',
  role: 'USER',
  operationalRole: 'VENDEDOR',
  sessionId: 'sess-1',
};

const FINANCEIRO: AuthUser = {
  ...USER,
  operationalRole: 'FINANCEIRO',
};

function makeService() {
  const prisma = {
    taskColumn: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'col-1', isDone: false },
        { id: 'col-2', isDone: true },
      ]),
    },
  };
  const agenda = {
    create: vi.fn().mockImplementation(async (_u, dto) => ({
      id: 'evt-1',
      ...dto,
    })),
  };
  const taskAccess = {
    myAccess: vi.fn().mockResolvedValue({ has_access: true }),
  };
  const taskPages = {
    list: vi
      .fn()
      .mockResolvedValue([
        { id: 'page-1', name: 'Comercial', archived_at: null },
      ]),
  };
  const taskBoard = {
    createTask: vi.fn().mockImplementation(async (_u, _p, dto) => ({
      id: 'task-1',
      title: dto.title,
      column_id: dto.column_id,
    })),
  };
  const taskDetail = {
    update: vi.fn().mockImplementation(async (_u, id, dto) => ({
      id,
      title: 'Enviar proposta',
      priority: dto.priority ?? 'NORMAL',
      due_at: dto.due_at ?? null,
    })),
    get: vi.fn().mockImplementation(async (_u, id) => ({
      id,
      title: 'Revisar contrato',
      priority: 'NORMAL',
      due_at: null,
    })),
  };

  const sessionService = {
    create: vi.fn().mockResolvedValue('sess-assistant-1'),
    read: vi.fn().mockResolvedValue(USER),
    destroy: vi.fn().mockResolvedValue(undefined),
  };
  const jwtService = {
    signAsync: vi.fn().mockResolvedValue('jwt-assistant-token'),
  };
  const redisStore = new Map<string, string>();
  const redis = {
    getVoiceAssistantMeta: vi.fn(async (id: string) => redisStore.get(id) ?? null),
    setVoiceAssistantMeta: vi.fn(async (id: string, value: string) => {
      redisStore.set(id, value);
    }),
    deleteVoiceAssistantMeta: vi.fn(async (id: string) => {
      redisStore.delete(id);
    }),
  };

  const service = new VoiceService(
    prisma as never,
    agenda as never,
    taskAccess as never,
    taskPages as never,
    taskBoard as never,
    taskDetail as never,
    sessionService as never,
    jwtService as never,
    redis as never,
  );

  return {
    service,
    prisma,
    agenda,
    taskAccess,
    taskPages,
    taskBoard,
    taskDetail,
    sessionService,
    jwtService,
    redis,
  };
}

describe('VoiceService', () => {
  const now = new Date('2026-12-29T13:00:00.000Z');
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
    process.env.REDIS_URL = 'redis://localhost:6379';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('cria agendamento a partir do texto falado', async () => {
    const { service, agenda } = makeService();

    const result = await service.execute(
      USER,
      { transcript: 'Agendar reunião com cliente amanhã às 15h' },
      now,
    );

    expect(result.intent).toBe('agenda');
    expect(agenda.create).toHaveBeenCalledWith(
      USER,
      expect.objectContaining({
        title: 'Reunião com cliente',
        scope: 'GENERAL',
        starts_at: '2026-12-30T18:00:00.000Z',
        ends_at: '2026-12-30T18:30:00.000Z',
      }),
    );
  });

  it('força escopo PERSONAL quando o perfil é FINANCEIRO', async () => {
    const { service, agenda } = makeService();

    await service.execute(
      FINANCEIRO,
      { transcript: 'Agendar fechamento amanhã às 11h' },
      now,
    );

    expect(agenda.create).toHaveBeenCalledWith(
      FINANCEIRO,
      expect.objectContaining({ scope: 'PERSONAL' }),
    );
  });

  it('cria tarefa na primeira coluna aberta e aplica prioridade/prazo', async () => {
    const { service, taskBoard, taskDetail } = makeService();

    const result = await service.execute(
      USER,
      { transcript: 'Criar tarefa enviar proposta amanhã prioridade alta' },
      now,
    );

    expect(result.intent).toBe('task');
    expect(taskBoard.createTask).toHaveBeenCalledWith(USER, 'page-1', {
      title: 'Enviar proposta',
      column_id: 'col-1',
    });
    expect(taskDetail.update).toHaveBeenCalledWith(USER, 'task-1', {
      priority: 'ALTA',
      due_at: '2026-12-30T21:00:00.000Z',
    });
  });

  it('bloqueia criação de tarefa quando usuário não tem acesso ao módulo', async () => {
    const { service, taskAccess } = makeService();
    taskAccess.myAccess.mockResolvedValue({ has_access: false });

    await expect(
      service.execute(USER, { transcript: 'Criar tarefa revisar lead' }, now),
    ).rejects.toBeInstanceOf(BusinessException);
  });

  it('rejeita comando vazio', async () => {
    const { service } = makeService();

    await expect(service.execute(USER, {}, now)).rejects.toBeInstanceOf(
      BusinessException,
    );
  });

  it('aceita aliases text e comando vindos de Siri/Google/webhooks', async () => {
    const { service, agenda } = makeService();

    await service.execute(
      USER,
      { text: 'Agendar call amanhã às 10h' },
      now,
    );
    await service.execute(
      USER,
      { comando: 'Agendar visita amanhã às 16h' },
      now,
    );

    expect(agenda.create).toHaveBeenCalledTimes(2);
    expect(agenda.create).toHaveBeenNthCalledWith(
      1,
      USER,
      expect.objectContaining({ title: 'Call' }),
    );
    expect(agenda.create).toHaveBeenNthCalledWith(
      2,
      USER,
      expect.objectContaining({ title: 'Visita' }),
    );
  });

  it('gera, consulta status e revoga token Bearer de assistentes (revogando o anterior)', async () => {
    const { service, sessionService, jwtService } = makeService();

    expect(await service.getAssistantTokenStatus(USER)).toEqual({
      connected: false,
      created_at: null,
      expires_at: null,
    });

    const first = await service.generateAssistantToken(USER);
    expect(first.token).toBe('jwt-assistant-token');
    expect(first.token_type).toBe('Bearer');
    expect(sessionService.create).toHaveBeenCalledTimes(1);
    expect(jwtService.signAsync).toHaveBeenCalledWith(
      { sessionId: 'sess-assistant-1', purpose: 'assistant' },
      expect.objectContaining({ expiresIn: '365d' }),
    );

    const status = await service.getAssistantTokenStatus(USER);
    expect(status.connected).toBe(true);
    expect(status.created_at).toBe(first.created_at);

    sessionService.create.mockResolvedValueOnce('sess-assistant-2');
    await service.generateAssistantToken(USER);
    expect(sessionService.destroy).toHaveBeenCalledWith('sess-assistant-1');

    const revoked = await service.revokeAssistantToken(USER);
    expect(revoked).toEqual({ revoked: true });
    expect(sessionService.destroy).toHaveBeenCalledWith('sess-assistant-2');
    expect(await service.getAssistantTokenStatus(USER)).toEqual({
      connected: false,
      created_at: null,
      expires_at: null,
    });
  });

  it('permite dois agendamentos consecutivos e rejeita starts_at inválido com BusinessException(400)', async () => {
    const { service, agenda } = makeService();

    const first = await service.execute(
      USER,
      { transcript: 'Agendar reunião 1 amanhã às 10h' },
      now,
    );
    const second = await service.execute(
      USER,
      { transcript: 'Agendar reunião 2 amanhã às 14h' },
      now,
    );

    expect(first.intent).toBe('agenda');
    expect(second.intent).toBe('agenda');
    expect(agenda.create).toHaveBeenCalledTimes(2);

    await expect(
      service.execute(
        USER,
        { intent: 'agenda', title: 'Teste inválido', starts_at: 'data-ruim' },
        now,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});
