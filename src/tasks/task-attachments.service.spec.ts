import { deflateRawSync } from 'node:zlib';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { extractDocumentPreviewText } from './task-attachment-preview.js';
import {
  MAX_ATTACHMENTS_PER_TASK,
  MAX_TASK_ATTACHMENT_BYTES,
  TaskAttachmentsService,
} from './task-attachments.service.js';
import { TASK_ERROR_CODES } from './task-errors.js';
import type { TaskPagesService } from './task-pages.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const CREATOR_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_MEMBER_ID = '44444444-4444-4444-8444-444444444444';
const PAGE_ID = '66666666-6666-4666-8666-666666666666';
const TASK_ID = '88888888-8888-4888-8888-888888888888';
const ATTACHMENT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const creator: AuthUser = {
  userId: CREATOR_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-creator',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

const admin: AuthUser = {
  userId: ADMIN_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-admin',
  role: 'ADMIN',
  operationalRole: 'ADMIN',
};

const otherMember: AuthUser = {
  userId: OTHER_MEMBER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-other',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

function createSingleEntryZip(fileName: string, content: string): Buffer {
  const nameBuf = Buffer.from(fileName, 'utf8');
  const raw = Buffer.from(content, 'utf8');
  const compressed = deflateRawSync(raw);

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(8, 8);
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(raw.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(localHeader, 30);

  const centralOffset = localHeader.length + compressed.length;
  const centralHeader = Buffer.alloc(46 + nameBuf.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(8, 10);
  centralHeader.writeUInt32LE(compressed.length, 20);
  centralHeader.writeUInt32LE(raw.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt32LE(0, 42);
  nameBuf.copy(centralHeader, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralHeader.length, 12);
  eocd.writeUInt32LE(centralOffset, 16);

  return Buffer.concat([localHeader, compressed, centralHeader, eocd]);
}

async function catchBusinessError(
  promise: Promise<unknown>,
): Promise<BusinessException> {
  const error = await promise.then(
    () => undefined,
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(BusinessException);
  return error as BusinessException;
}

describe('extractDocumentPreviewText', () => {
  it('@spec:AC-463 extrai prévia de TXT e CSV e marca truncamento quando ultrapassa o limite de linhas', () => {
    const linhas = Array.from({ length: 60 }, (_, i) => `Linha ${i + 1}`);
    const txt = extractDocumentPreviewText(
      'notas.txt',
      'text/plain',
      Buffer.from(linhas.join('\n'), 'utf8'),
    );
    expect(txt).toEqual({
      kind: 'text',
      text: linhas.slice(0, 45).join('\n'),
      truncated: true,
    });

    const csv = extractDocumentPreviewText(
      'tabela.csv',
      'text/csv',
      Buffer.from('Nome,Valor\nCliente A,700', 'utf8'),
    );
    expect(csv).toEqual({
      kind: 'csv',
      text: 'Nome,Valor\nCliente A,700',
      truncated: false,
    });
  });

  it('@spec:AC-463 extrai texto da primeira página de arquivos DOCX e ODT em memória e devolve null para PDF ou ZIP inválido', () => {
    const docxBuffer = createSingleEntryZip(
      'word/document.xml',
      '<w:document><w:body><w:p><w:r><w:t>Proposta Comercial &amp; Contrato</w:t></w:r></w:p><w:p><w:r><w:t>Valor mensal: R$ 700,00</w:t></w:r></w:p></w:body></w:document>',
    );
    expect(
      extractDocumentPreviewText(
        'proposta.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        docxBuffer,
      ),
    ).toEqual({
      kind: 'text',
      text: 'Proposta Comercial & Contrato\nValor mensal: R$ 700,00',
      truncated: false,
    });

    const odtBuffer = createSingleEntryZip(
      'content.xml',
      '<office:document-content><office:body><office:text><text:p>Resumo inicial</text:p></office:text></office:body></office:document-content>',
    );
    expect(
      extractDocumentPreviewText(
        'resumo.odt',
        'application/vnd.oasis.opendocument.text',
        odtBuffer,
      ),
    ).toEqual({
      kind: 'text',
      text: 'Resumo inicial',
      truncated: false,
    });

    expect(
      extractDocumentPreviewText(
        'arquivo.pdf',
        'application/pdf',
        Buffer.from('%PDF-1.4'),
      ),
    ).toBeNull();
    expect(
      extractDocumentPreviewText(
        'quebrado.docx',
        'application/octet-stream',
        Buffer.from('nao-zip'),
      ),
    ).toBeNull();
  });
});

describe('TaskAttachmentsService', () => {
  let prisma: {
    task: { findFirst: ReturnType<typeof vi.fn> };
    user: { findFirst: ReturnType<typeof vi.fn> };
    taskAttachment: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
  };
  let pages: { assertCanReadPage: ReturnType<typeof vi.fn> };
  let service: TaskAttachmentsService;

  beforeEach(() => {
    prisma = {
      task: {
        findFirst: vi.fn(async () => ({
          id: TASK_ID,
          pageId: PAGE_ID,
          createdById: CREATOR_ID,
        })),
      },
      user: {
        findFirst: vi.fn(async () => ({ name: 'Ana Vendedora' })),
      },
      taskAttachment: {
        findMany: vi.fn(async () => [
          {
            id: ATTACHMENT_ID,
            fileName: 'contrato.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 1024,
            userId: CREATOR_ID,
            authorName: 'Ana Vendedora',
            createdAt: new Date('2026-12-16T00:00:00.000Z'),
          },
        ]),
        findFirst: vi.fn(async () => ({
          id: ATTACHMENT_ID,
          fileName: 'notas.txt',
          mimeType: 'text/plain',
          sizeBytes: 12,
          userId: CREATOR_ID,
          authorName: 'Ana Vendedora',
          content: Uint8Array.from(Buffer.from('Olá mundo!\n2', 'utf8')),
          createdAt: new Date('2026-12-16T00:00:00.000Z'),
        })),
        count: vi.fn(async () => 0),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: ATTACHMENT_ID,
          fileName: data.fileName,
          mimeType: data.mimeType,
          sizeBytes: data.sizeBytes,
          userId: data.userId,
          authorName: data.authorName,
          createdAt: new Date('2026-12-16T00:00:00.000Z'),
        })),
        delete: vi.fn(async () => ({})),
      },
    };
    pages = {
      assertCanReadPage: vi.fn(async () => ({ id: PAGE_ID })),
    };

    service = new TaskAttachmentsService(
      prisma as unknown as PrismaService,
      pages as unknown as TaskPagesService,
    );
  });

  it('@spec:AC-460 lista, envia arquivo sanitizando o nome, devolve binário e prévia textual', async () => {
    const lista = await service.list(creator, TASK_ID);
    expect(lista).toHaveLength(1);
    expect(lista[0].file_name).toBe('contrato.pdf');

    const criado = await service.upload(creator, TASK_ID, {
      originalname: '../pasta/foto:cliente.png',
      mimetype: 'image/png',
      size: 4,
      buffer: Buffer.from([1, 2, 3, 4]),
    });
    expect(criado.file_name).toBe('fotocliente.png');
    expect(criado.mime_type).toBe('image/png');

    const binario = await service.getBinary(creator, TASK_ID, ATTACHMENT_ID);
    expect(binario.fileName).toBe('notas.txt');
    expect(binario.buffer.toString('utf8')).toBe('Olá mundo!\n2');

    const preview = await service.getPreviewText(
      creator,
      TASK_ID,
      ATTACHMENT_ID,
    );
    expect(preview).toEqual({
      kind: 'text',
      text: 'Olá mundo!\n2',
      truncated: false,
    });
  });

  it('@spec:AC-461 valida arquivo vazio, tamanho > 10 MB, tipo não permitido e limite de 20 anexos', async () => {
    const vazio = await catchBusinessError(
      service.upload(creator, TASK_ID, undefined),
    );
    expect(vazio.code).toBe(TASK_ERROR_CODES.invalidAttachment);

    const grande = await catchBusinessError(
      service.upload(creator, TASK_ID, {
        originalname: 'grande.pdf',
        mimetype: 'application/pdf',
        size: MAX_TASK_ATTACHMENT_BYTES + 1,
        buffer: Buffer.from([1]),
      }),
    );
    expect(grande.code).toBe(TASK_ERROR_CODES.attachmentTooLarge);

    const proibido = await catchBusinessError(
      service.upload(creator, TASK_ID, {
        originalname: 'script.exe',
        mimetype: 'application/x-msdownload',
        size: 10,
        buffer: Buffer.from([1]),
      }),
    );
    expect(proibido.code).toBe(TASK_ERROR_CODES.attachmentTypeNotAllowed);

    prisma.taskAttachment.count.mockResolvedValueOnce(MAX_ATTACHMENTS_PER_TASK);
    const limite = await catchBusinessError(
      service.upload(creator, TASK_ID, {
        originalname: 'ok.pdf',
        mimetype: 'application/pdf',
        size: 10,
        buffer: Buffer.from([1]),
      }),
    );
    expect(limite.code).toBe(TASK_ERROR_CODES.attachmentLimitReached);
  });

  it('@spec:AC-462 só permite excluir ao autor, criador da tarefa ou Admin', async () => {
    const negado = await catchBusinessError(
      service.remove(otherMember, TASK_ID, ATTACHMENT_ID),
    );
    expect(negado.status).toBe(403);
    expect(negado.code).toBe(TASK_ERROR_CODES.forbidden);

    const okAdmin = await service.remove(admin, TASK_ID, ATTACHMENT_ID);
    expect(okAdmin).toEqual({ deleted: true, id: ATTACHMENT_ID });
    expect(prisma.taskAttachment.delete).toHaveBeenCalledWith({
      where: { id: ATTACHMENT_ID },
    });
  });
});
