import { describe, expect, it, vi } from 'vitest';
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

  const service = new VoiceService(
    prisma as never,
    agenda as never,
    taskAccess as never,
    taskPages as never,
    taskBoard as never,
    taskDetail as never,
  );

  return { service, prisma, agenda, taskAccess, taskPages, taskBoard, taskDetail };
}

describe('VoiceService', () => {
  const now = new Date('2026-12-29T13:00:00.000Z');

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
});
