import { BusinessException } from '../common/errors/business.exception.js';
import type { AuthUser } from '../common/auth/auth.types.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { RealtimeEventsService } from '../realtime/realtime-events.service.js';
import {
  AgendaExtrasService,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_EVENT,
  sanitizeFileName,
} from './agenda-extras.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const EVENTO_ID = '22222222-2222-4222-8222-222222222222';
const DONO_ID = '33333333-3333-4333-8333-333333333333';
const PARTICIPANTE_ID = '44444444-4444-4444-8444-444444444444';
const TERCEIRO_ID = '55555555-5555-4555-8555-555555555555';
const ADMIN_ID = '66666666-6666-4666-8666-666666666666';

const dono: AuthUser = {
  userId: DONO_ID,
  tenantId: TENANT_ID,
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
  sessionId: 'sess-dono',
};

const participante: AuthUser = {
  userId: PARTICIPANTE_ID,
  tenantId: TENANT_ID,
  role: 'USUARIO',
  operationalRole: 'CAPTADOR',
  sessionId: 'sess-part',
};

const terceiro: AuthUser = {
  userId: TERCEIRO_ID,
  tenantId: TENANT_ID,
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
  sessionId: 'sess-terceiro',
};

const admin: AuthUser = {
  userId: ADMIN_ID,
  tenantId: TENANT_ID,
  role: 'ADMIN',
  operationalRole: 'ADMIN',
  sessionId: 'sess-admin',
};

const financeiro: AuthUser = {
  userId: TERCEIRO_ID,
  tenantId: TENANT_ID,
  role: 'USUARIO',
  operationalRole: 'FINANCEIRO',
  sessionId: 'sess-financeiro',
};

async function catchBusinessError(
  promise: Promise<unknown>,
): Promise<BusinessException> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof BusinessException) {
      return error;
    }
    throw error;
  }
  throw new Error('Esperava BusinessException, mas a chamada resolveu.');
}

function createMockSetup() {
  const prisma = {
    agendaEvent: {
      findFirst: vi.fn(async () => ({
        id: EVENTO_ID,
        ownerUserId: DONO_ID,
        participants: [{ userId: PARTICIPANTE_ID }],
        description: 'Apresentação comercial',
        location: 'Sala 3',
        videoUrl: 'https://meet.google.com/abc-defg-hij',
        subtasks: [
          {
            id: 'sub-1',
            title: 'Preparar proposta',
            completed: false,
            position: 0,
            createdAt: new Date('2026-12-10T10:00:00.000Z'),
          },
        ],
        comments: [
          {
            id: 'cmt-1',
            content: 'Reunião confirmada.',
            userId: DONO_ID,
            authorName: 'Ana Vendedora',
            createdAt: new Date('2026-12-10T10:10:00.000Z'),
            updatedAt: new Date('2026-12-10T10:10:00.000Z'),
          },
        ],
        attachments: [
          {
            id: 'att-1',
            fileName: 'proposta.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 2048,
            userId: DONO_ID,
            authorName: 'Ana Vendedora',
            createdAt: new Date('2026-12-10T10:20:00.000Z'),
          },
        ],
      })),
    },
    user: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => ({
        name:
          where.id === DONO_ID
            ? 'Ana Vendedora'
            : where.id === PARTICIPANTE_ID
              ? 'Carlos Captador'
              : 'Outro Usuário',
      })),
    },
    agendaEventSubtask: {
      findMany: vi.fn(async () => [
        {
          id: 'sub-1',
          title: 'Preparar proposta',
          completed: false,
          position: 0,
          createdAt: new Date('2026-12-10T10:00:00.000Z'),
        },
      ]),
      findFirst: vi.fn(async () => ({ id: 'sub-1', position: 0 })),
      create: vi.fn(
        async ({ data }: { data: { title: string; position: number } }) => ({
          id: 'sub-2',
          title: data.title,
          completed: false,
          position: data.position,
          createdAt: new Date('2026-12-10T10:05:00.000Z'),
        }),
      ),
      update: vi.fn(
        async ({
          data,
        }: {
          data: { title?: string; completed?: boolean };
        }) => ({
          id: 'sub-1',
          title: data.title ?? 'Preparar proposta',
          completed: data.completed ?? true,
          position: 0,
          createdAt: new Date('2026-12-10T10:00:00.000Z'),
        }),
      ),
      delete: vi.fn(async () => ({ id: 'sub-1' })),
    },
    agendaEventComment: {
      findMany: vi.fn(async () => [
        {
          id: 'cmt-1',
          content: 'Reunião confirmada.',
          userId: DONO_ID,
          authorName: 'Ana Vendedora',
          createdAt: new Date('2026-12-10T10:10:00.000Z'),
        },
      ]),
      findFirst: vi.fn(async () => ({ id: 'cmt-1', userId: TERCEIRO_ID })),
      create: vi.fn(
        async ({
          data,
        }: {
          data: { userId: string; authorName: string; content: string };
        }) => ({
          id: 'cmt-2',
          userId: data.userId,
          authorName: data.authorName,
          content: data.content,
          createdAt: new Date('2026-12-10T10:15:00.000Z'),
          updatedAt: new Date('2026-12-10T10:15:00.000Z'),
        }),
      ),
      update: vi.fn(async ({ data }: { data: { content: string } }) => ({
        id: 'cmt-1',
        userId: TERCEIRO_ID,
        authorName: 'Outro Usuário',
        content: data.content,
        createdAt: new Date('2026-12-10T10:10:00.000Z'),
        updatedAt: new Date('2026-12-10T10:20:00.000Z'),
      })),
      delete: vi.fn(async () => ({ id: 'cmt-1' })),
    },
    agendaEventAttachment: {
      findMany: vi.fn(async () => [
        {
          id: 'att-1',
          fileName: 'proposta.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 2048,
          userId: DONO_ID,
          authorName: 'Ana Vendedora',
          createdAt: new Date('2026-12-10T10:20:00.000Z'),
        },
      ]),
      findFirst: vi.fn(async () => ({
        id: 'att-1',
        fileName: 'proposta.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 12,
        userId: DONO_ID,
        content: Uint8Array.from(Buffer.from('conteudo-pdf')),
      })),
      count: vi.fn(async () => 0),
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            fileName: string;
            mimeType: string;
            sizeBytes: number;
            userId: string;
            authorName: string;
          };
        }) => ({
          id: 'att-2',
          fileName: data.fileName,
          mimeType: data.mimeType,
          sizeBytes: data.sizeBytes,
          userId: data.userId,
          authorName: data.authorName,
          createdAt: new Date('2026-12-10T10:25:00.000Z'),
        }),
      ),
      delete: vi.fn(async () => ({ id: 'att-1' })),
    },
  };

  const realtime = { emit: vi.fn() };
  const service = new AgendaExtrasService(
    prisma as unknown as PrismaService,
    realtime as unknown as RealtimeEventsService,
  );

  return { prisma, realtime, service };
}

describe('AgendaExtrasService', () => {
  it('lista detalhes em uma única consulta sem trafegar bytes dos anexos @spec:AC-339', async () => {
    const { service, prisma } = createMockSetup();

    const details = await service.getDetails(terceiro, EVENTO_ID);

    expect(details.event).toEqual({
      description: 'Apresentação comercial',
      location: 'Sala 3',
      video_url: 'https://meet.google.com/abc-defg-hij',
    });
    expect(details.subtasks).toHaveLength(1);
    expect(details.comments).toHaveLength(1);
    expect(details.attachments).toEqual([
      expect.objectContaining({
        id: 'att-1',
        file_name: 'proposta.pdf',
        size_bytes: 2048,
      }),
    ]);
    expect(prisma.agendaEvent.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.agendaEventSubtask.findMany).not.toHaveBeenCalled();
    expect(prisma.agendaEventComment.findMany).not.toHaveBeenCalled();
    expect(prisma.agendaEventAttachment.findMany).not.toHaveBeenCalled();
    const consulta = prisma.agendaEvent.findFirst.mock.calls[0]?.[0] as {
      select: { attachments: { select: Record<string, unknown> } };
    };
    expect(consulta.select.attachments.select).not.toHaveProperty('content');
  });

  it('permite criar, concluir e excluir subtarefa para dono ou participante e bloqueia terceiro @spec:AC-340', async () => {
    const { service, realtime } = createMockSetup();

    const criada = await service.createSubtask(participante, EVENTO_ID, {
      title: 'Enviar link da chamada',
    });
    expect(criada).toMatchObject({
      title: 'Enviar link da chamada',
      position: 1,
      completed: false,
    });

    const atualizada = await service.updateSubtask(dono, EVENTO_ID, 'sub-1', {
      completed: true,
    });
    expect(atualizada.completed).toBe(true);

    const erro = await catchBusinessError(
      service.createSubtask(terceiro, EVENTO_ID, { title: 'Intruso' }),
    );
    expect(erro.getStatus()).toBe(403);
    expect(erro.code).toBe('FORBIDDEN');

    const removida = await service.deleteSubtask(admin, EVENTO_ID, 'sub-1');
    expect(removida).toEqual({ deleted: true, id: 'sub-1' });
    expect(realtime.emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'agenda.changed' }),
    );
  });

  it('deixa membro do tenant comentar e restringe exclusão ao autor, dono ou admin @spec:AC-341', async () => {
    const { service, prisma } = createMockSetup();

    const criado = await service.createComment(terceiro, EVENTO_ID, {
      content: 'Posso participar como ouvinte?',
    });
    expect(criado).toMatchObject({
      author_id: TERCEIRO_ID,
      author_name: 'Outro Usuário',
      content: 'Posso participar como ouvinte?',
    });

    // Terceiro é autor de `cmt-1` no mock -> pode remover o próprio comentário.
    await expect(
      service.deleteComment(terceiro, EVENTO_ID, 'cmt-1'),
    ).resolves.toEqual({ deleted: true, id: 'cmt-1' });

    // Se o comentário for do dono, outro usuário não pode excluir.
    prisma.agendaEventComment.findFirst.mockResolvedValueOnce({
      id: 'cmt-1',
      userId: DONO_ID,
    });
    const erro = await catchBusinessError(
      service.deleteComment(terceiro, EVENTO_ID, 'cmt-1'),
    );
    expect(erro.getStatus()).toBe(403);
    expect(erro.code).toBe('FORBIDDEN');
  });

  it('edita comentário para autor, dono ou Admin, preserva autoria e recusa outra pessoa @spec:AC-520', async () => {
    const { service, prisma } = createMockSetup();

    const editadoPeloAutor = await service.updateComment(
      terceiro,
      EVENTO_ID,
      'cmt-1',
      { content: 'Texto corrigido pelo autor.' },
    );
    expect(editadoPeloAutor).toMatchObject({
      author_id: TERCEIRO_ID,
      author_name: 'Outro Usuário',
      content: 'Texto corrigido pelo autor.',
      created_at: new Date('2026-12-10T10:10:00.000Z'),
      updated_at: new Date('2026-12-10T10:20:00.000Z'),
    });

    await expect(
      service.updateComment(dono, EVENTO_ID, 'cmt-1', {
        content: 'Texto corrigido pelo dono.',
      }),
    ).resolves.toMatchObject({ content: 'Texto corrigido pelo dono.' });

    await expect(
      service.updateComment(admin, EVENTO_ID, 'cmt-1', {
        content: 'Texto corrigido pelo Admin.',
      }),
    ).resolves.toMatchObject({ content: 'Texto corrigido pelo Admin.' });

    prisma.agendaEventComment.findFirst.mockResolvedValueOnce({
      id: 'cmt-1',
      userId: TERCEIRO_ID,
    });
    const erro = await catchBusinessError(
      service.updateComment(participante, EVENTO_ID, 'cmt-1', {
        content: 'Tentativa sem permissão.',
      }),
    );
    expect(erro.getStatus()).toBe(403);
    expect(erro.code).toBe('FORBIDDEN');
  });

  it('faz upload de arquivo válido, valida limites/extensões e permite download @spec:AC-342', async () => {
    const { service, prisma } = createMockSetup();

    const enviado = await service.uploadAttachment(dono, EVENTO_ID, {
      originalname: '../pasta/contrato "final".pdf',
      mimetype: 'application/pdf',
      size: 1024,
      buffer: Buffer.from('%PDF-1.7'),
    });

    expect(enviado).toMatchObject({
      file_name: 'contrato final.pdf',
      mime_type: 'application/pdf',
      size_bytes: 1024,
    });

    const baixado = await service.downloadAttachment(
      terceiro,
      EVENTO_ID,
      'att-1',
    );
    expect(baixado.fileName).toBe('proposta.pdf');
    expect(baixado.buffer.toString()).toBe('conteudo-pdf');

    const erroVazio = await catchBusinessError(
      service.uploadAttachment(dono, EVENTO_ID, undefined),
    );
    expect(erroVazio.code).toBe('INVALID_ATTACHMENT');

    const erroGrande = await catchBusinessError(
      service.uploadAttachment(dono, EVENTO_ID, {
        originalname: 'grande.pdf',
        mimetype: 'application/pdf',
        size: MAX_ATTACHMENT_BYTES + 1,
        buffer: Buffer.from('x'),
      }),
    );
    expect(erroGrande.code).toBe('ATTACHMENT_TOO_LARGE');

    const erroTipo = await catchBusinessError(
      service.uploadAttachment(dono, EVENTO_ID, {
        originalname: 'virus.exe',
        mimetype: 'application/x-msdownload',
        size: 100,
        buffer: Buffer.from('MZ'),
      }),
    );
    expect(erroTipo.code).toBe('ATTACHMENT_TYPE_NOT_ALLOWED');

    prisma.agendaEventAttachment.count.mockResolvedValueOnce(
      MAX_ATTACHMENTS_PER_EVENT,
    );
    const erroLimite = await catchBusinessError(
      service.uploadAttachment(dono, EVENTO_ID, {
        originalname: 'extra.pdf',
        mimetype: 'application/pdf',
        size: 100,
        buffer: Buffer.from('%PDF'),
      }),
    );
    expect(erroLimite.code).toBe('ATTACHMENT_LIMIT_REACHED');

    // Participante não pode excluir anexo enviado pelo dono.
    const erroExclusao = await catchBusinessError(
      service.deleteAttachment(participante, EVENTO_ID, 'att-1'),
    );
    expect(erroExclusao.getStatus()).toBe(403);
    expect(sanitizeFileName('a/b/c.png')).toBe('c.png');
  });

  it('bloqueia Financeiro nos detalhes e mutações de evento geral', async () => {
    const { service } = createMockSetup();

    const erroDetails = await catchBusinessError(
      service.getDetails(financeiro, EVENTO_ID),
    );
    expect(erroDetails.getStatus()).toBe(403);

    const erroComment = await catchBusinessError(
      service.createComment(financeiro, EVENTO_ID, { content: 'Olá' }),
    );
    expect(erroComment.getStatus()).toBe(403);
  });

  it('Admin visualiza e baixa anexo de agenda pessoal alheia, mas não pode alterar subtarefas, comentários ou anexos', async () => {
    const { service, prisma } = createMockSetup();
    prisma.agendaEvent.findFirst.mockResolvedValue({
      id: EVENTO_ID,
      ownerUserId: DONO_ID,
      scope: 'PERSONAL',
      participants: [{ userId: DONO_ID }],
      description: 'Pessoal',
      location: null,
      videoUrl: null,
      subtasks: [],
      comments: [],
      attachments: [],
    });

    await expect(service.getDetails(admin, EVENTO_ID)).resolves.toMatchObject({
      event: { description: 'Pessoal' },
    });

    await expect(
      service.downloadAttachment(admin, EVENTO_ID, 'att-1'),
    ).resolves.toMatchObject({ fileName: 'proposta.pdf' });

    for (const acao of [
      service.createSubtask(admin, EVENTO_ID, { title: 'Sub' }),
      service.updateSubtask(admin, EVENTO_ID, 'sub-1', { completed: true }),
      service.deleteSubtask(admin, EVENTO_ID, 'sub-1'),
      service.createComment(admin, EVENTO_ID, { content: 'Comentário' }),
      service.updateComment(admin, EVENTO_ID, 'cmt-1', {
        content: 'Comentário editado',
      }),
      service.deleteComment(admin, EVENTO_ID, 'cmt-1'),
      service.uploadAttachment(admin, EVENTO_ID, {
        originalname: 'doc.pdf',
        mimetype: 'application/pdf',
        size: 10,
        buffer: Buffer.from('%PDF'),
      }),
      service.deleteAttachment(admin, EVENTO_ID, 'att-1'),
    ]) {
      const erro = await catchBusinessError(acao);
      expect(erro.getStatus()).toBe(403);
      expect(erro.code).toBe('FORBIDDEN');
    }

    // Outro usuário não-Admin não pode sequer ver os detalhes da agenda pessoal alheia.
    const erroTerceiro = await catchBusinessError(
      service.getDetails(terceiro, EVENTO_ID),
    );
    expect(erroTerceiro.getStatus()).toBe(403);
  });
});
