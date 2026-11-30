import type { Request, Response } from 'express';
import type { AuthUser } from '../common/auth/auth.types.js';
import { RealtimeController } from './realtime.controller.js';
import { RealtimeEventsService } from './realtime-events.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const OUTRO_TENANT = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const OUTRO_USUARIO = '44444444-4444-4444-8444-444444444444';

const vendedor: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-1',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

/** Resposta falsa que guarda o que foi escrito. */
function respostaFalsa() {
  const escritas: string[] = [];
  const ouvintes: Record<string, () => void> = {};

  return {
    escritas,
    ouvintes,
    resposta: {
      setHeader: vi.fn(),
      flushHeaders: vi.fn(),
      write: vi.fn((trecho: string) => {
        escritas.push(trecho);
      }),
      on: vi.fn((evento: string, ouvinte: () => void) => {
        ouvintes[evento] = ouvinte;
      }),
    } as unknown as Response,
  };
}

describe('Gateway de tempo real', () => {
  let realtime: RealtimeEventsService;
  let controller: RealtimeController;

  beforeEach(() => {
    realtime = new RealtimeEventsService();
    controller = new RealtimeController(realtime);
  });

  it('abre o fluxo com o cabeçalho de SSE @spec:AC-273', () => {
    const { resposta } = respostaFalsa();

    controller.events(
      vendedor,
      { on: vi.fn() } as unknown as Request,
      resposta,
    );

    expect(resposta.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'text/event-stream',
    );
    expect(resposta.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'no-cache',
    );
  });

  it('entrega o evento do próprio tenant @spec:AC-273', () => {
    const { resposta, escritas } = respostaFalsa();

    controller.events(
      vendedor,
      { on: vi.fn() } as unknown as Request,
      resposta,
    );

    realtime.emit({
      tenantId: TENANT_ID,
      type: 'notification',
      payload: { id: 'ntf-1' },
    });

    expect(escritas.join('')).toContain('event: notification');
    expect(escritas.join('')).toContain('ntf-1');
  });

  it('não entrega o evento de outro tenant @spec:AC-273', () => {
    const { resposta, escritas } = respostaFalsa();

    controller.events(
      vendedor,
      { on: vi.fn() } as unknown as Request,
      resposta,
    );

    realtime.emit({
      tenantId: OUTRO_TENANT,
      type: 'notification',
      payload: { id: 'ntf-alheio' },
    });

    expect(escritas.join('')).not.toContain('ntf-alheio');
  });

  it('só entrega o evento pessoal ao próprio dono @spec:AC-270', () => {
    const { resposta, escritas } = respostaFalsa();

    controller.events(
      vendedor,
      { on: vi.fn() } as unknown as Request,
      resposta,
    );

    realtime.emit({
      tenantId: TENANT_ID,
      userId: OUTRO_USUARIO,
      type: 'notification',
      payload: { id: 'ntf-de-outro' },
    });

    expect(escritas.join('')).not.toContain('ntf-de-outro');
  });
});
