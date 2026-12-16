import type { PrismaService } from '../prisma/prisma.service.js';
import {
  TRASH_RETENTION_DAYS,
  TrashPurgeService,
} from './trash-purge.service.js';

/** Agora fixo: 15/12/2026, 12:00 UTC. */
const AGORA = new Date('2026-12-15T12:00:00.000Z');

/** 30 dias antes de `AGORA` — o corte da limpeza. */
const LIMITE = new Date(
  AGORA.getTime() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000,
);

describe('TrashPurgeService', () => {
  let prisma: {
    task: { deleteMany: ReturnType<typeof vi.fn> };
    taskColumn: { deleteMany: ReturnType<typeof vi.fn> };
    taskPage: { deleteMany: ReturnType<typeof vi.fn> };
    agendaEvent: { deleteMany: ReturnType<typeof vi.fn> };
  };
  let service: TrashPurgeService;

  beforeEach(() => {
    prisma = {
      task: { deleteMany: vi.fn(async () => ({ count: 2 })) },
      taskColumn: { deleteMany: vi.fn(async () => ({ count: 1 })) },
      taskPage: { deleteMany: vi.fn(async () => ({ count: 1 })) },
      agendaEvent: { deleteMany: vi.fn(async () => ({ count: 3 })) },
    };

    service = new TrashPurgeService(prisma as unknown as PrismaService);
  });

  it('apaga de vez o que passou de 30 dias, na ordem tarefas, colunas, páginas e eventos @spec:AC-427', async () => {
    const resultado = await service.scan(AGORA);

    const velho = { lt: LIMITE };

    expect(prisma.task.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { deletedAt: velho },
          { column: { deletedAt: velho } },
          { page: { deletedAt: velho } },
        ],
      },
    });
    expect(prisma.taskColumn.deleteMany).toHaveBeenCalledWith({
      where: { OR: [{ deletedAt: velho }, { page: { deletedAt: velho } }] },
    });
    expect(prisma.taskPage.deleteMany).toHaveBeenCalledWith({
      where: { deletedAt: velho },
    });
    expect(prisma.agendaEvent.deleteMany).toHaveBeenCalledWith({
      where: { deletedAt: velho },
    });

    expect(resultado).toEqual({
      tarefas: 2,
      colunas: 1,
      paginas: 1,
      eventos: 3,
    });
  });

  it('usa o relógio que o job passar, sem depender do tempo real @spec:AC-427', async () => {
    const outroAgora = new Date('2027-02-01T12:00:00.000Z');

    await service.scan(outroAgora);

    const argumentos = prisma.taskPage.deleteMany.mock.calls[0][0] as {
      where: { deletedAt: { lt: Date } };
    };

    expect(argumentos.where.deletedAt.lt).toEqual(
      new Date(
        outroAgora.getTime() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000,
      ),
    );
  });

  it('não apaga nada quando a lixeira está vazia @spec:AC-427', async () => {
    prisma.task.deleteMany.mockResolvedValue({ count: 0 });
    prisma.taskColumn.deleteMany.mockResolvedValue({ count: 0 });
    prisma.taskPage.deleteMany.mockResolvedValue({ count: 0 });
    prisma.agendaEvent.deleteMany.mockResolvedValue({ count: 0 });

    const resultado = await service.scan(AGORA);

    expect(resultado).toEqual({
      tarefas: 0,
      colunas: 0,
      paginas: 0,
      eventos: 0,
    });
  });
});
