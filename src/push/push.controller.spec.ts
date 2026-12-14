import type { AuthUser } from '../common/auth/auth.types.js';
import { PushController } from './push.controller.js';
import type { PushService } from './push.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const SUB_ID = '44444444-4444-4444-8444-444444444444';

const vendedor: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-1',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15';

describe('PushController', () => {
  let push: {
    publicKey: ReturnType<typeof vi.fn>;
    subscribe: ReturnType<typeof vi.fn>;
    list: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    sendTest: ReturnType<typeof vi.fn>;
  };
  let controller: PushController;

  beforeEach(() => {
    push = {
      publicKey: vi
        .fn()
        .mockReturnValue({ public_key: 'chave-publica', enabled: true }),
      subscribe: vi.fn().mockResolvedValue({ id: SUB_ID, platform: 'ios' }),
      list: vi.fn().mockResolvedValue([]),
      remove: vi.fn().mockResolvedValue({ removed: true }),
      sendTest: vi.fn().mockResolvedValue([{ status: 'SENT' }]),
    };

    controller = new PushController(push as unknown as PushService);
  });

  it('entrega a chave pública e o estado do envio @spec:AC-331', () => {
    expect(controller.publicKey()).toEqual({
      public_key: 'chave-publica',
      enabled: true,
    });
  });

  it('registra o aparelho com o User-Agent do navegador @spec:AC-327', async () => {
    const dto = {
      endpoint: 'https://web.push.apple.com/abc',
      keys: { p256dh: 'p256dh', auth: 'auth' },
    };

    await controller.subscribe(dto, vendedor, IPHONE);

    expect(push.subscribe).toHaveBeenCalledWith(vendedor, dto, IPHONE);
  });

  it('remove o aparelho informado @spec:AC-330', async () => {
    await controller.remove(SUB_ID, vendedor);

    expect(push.remove).toHaveBeenCalledWith(vendedor, SUB_ID);
  });

  it('devolve o resultado do teste por aparelho @spec:AC-333', async () => {
    const resultados = await controller.test(vendedor);

    expect(push.sendTest).toHaveBeenCalledWith(vendedor);
    expect(resultados).toEqual([{ status: 'SENT' }]);
  });
});
