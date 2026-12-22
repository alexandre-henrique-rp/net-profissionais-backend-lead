import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { PushService, type PushSender } from './push.service.js';

/**
 * A configuração de ambiente é o único lugar que decide se o push está
 * ligado — o teste troca o conteúdo para simular o servidor sem chaves.
 */
const estado = vi.hoisted(() => ({
  env: {
    FRONTEND_URL: 'https://teste.kingdevtec.com',
    PUSH_ENABLED: true,
    VAPID_PUBLIC_KEY: 'chave-publica',
    VAPID_PRIVATE_KEY: 'chave-privada',
    VAPID_SUBJECT: 'mailto:suporte@netprofissional.com.br',
  } as Record<string, unknown>,
}));

vi.mock('../config/env.js', () => ({ env: () => estado.env }));

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const SUB_ID = '44444444-4444-4444-8444-444444444444';
const OUTRA_SUB_ID = '55555555-5555-4555-8555-555555555555';
const NOTIFICACAO_ID = '66666666-6666-4666-8666-666666666666';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc123';

const vendedor: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-1',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15';

/** Assinatura como o banco devolve. */
function assinatura(overrides: Record<string, unknown> = {}) {
  return {
    id: SUB_ID,
    tenantId: TENANT_ID,
    userId: USER_ID,
    endpoint: ENDPOINT,
    p256dh: 'p256dh',
    auth: 'auth',
    platform: 'android',
    userAgent: 'Mozilla/5.0 (Linux; Android 14)',
    createdAt: new Date('2026-12-14T10:00:00.000Z'),
    updatedAt: new Date('2026-12-14T10:00:00.000Z'),
    ...overrides,
  };
}

/** Entrega como o banco devolve. */
function entrega(overrides: Record<string, unknown> = {}) {
  return {
    id: 'entrega-1',
    tenantId: TENANT_ID,
    userId: USER_ID,
    subscriptionId: SUB_ID,
    notificationId: NOTIFICACAO_ID,
    title: 'Reunião em 30 minutos',
    status: 'SENT',
    httpStatus: 201,
    errorMessage: null,
    endpointHost: 'fcm.googleapis.com',
    createdAt: new Date('2026-12-14T11:00:00.000Z'),
    ...overrides,
  };
}

/** Erro de regra de negócio lançado pelo serviço. */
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

describe('PushService', () => {
  let prisma: {
    pushSubscription: {
      upsert: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    pushDelivery: {
      create: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
    };
    notification: { count: ReturnType<typeof vi.fn> };
  };
  let sender: { send: ReturnType<typeof vi.fn> };
  let service: PushService;

  beforeEach(() => {
    estado.env = {
      FRONTEND_URL: 'https://teste.kingdevtec.com',
      PUSH_ENABLED: true,
      VAPID_PUBLIC_KEY: 'chave-publica',
      VAPID_PRIVATE_KEY: 'chave-privada',
      VAPID_SUBJECT: 'mailto:suporte@netprofissional.com.br',
    };

    prisma = {
      pushSubscription: {
        upsert: vi.fn().mockResolvedValue(assinatura()),
        findMany: vi.fn().mockResolvedValue([assinatura()]),
        findFirst: vi.fn().mockResolvedValue({ id: SUB_ID }),
        delete: vi.fn().mockResolvedValue(assinatura()),
      },
      pushDelivery: {
        create: vi.fn().mockResolvedValue(entrega()),
        findMany: vi.fn().mockResolvedValue([entrega()]),
      },
      notification: { count: vi.fn().mockResolvedValue(4) },
    };

    sender = { send: vi.fn().mockResolvedValue({ statusCode: 201 }) };

    service = new PushService(
      prisma as unknown as PrismaService,
      sender as unknown as PushSender,
    );
  });

  describe('aparelhos', () => {
    it('registra o aparelho com a plataforma identificada @spec:AC-327', async () => {
      const aparelho = await service.subscribe(
        vendedor,
        { endpoint: ENDPOINT, keys: { p256dh: 'p256dh', auth: 'auth' } },
        IPHONE,
      );

      expect(prisma.pushSubscription.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { endpoint: ENDPOINT },
          create: expect.objectContaining({
            tenantId: TENANT_ID,
            userId: USER_ID,
            platform: 'ios',
            userAgent: IPHONE,
          }),
        }),
      );
      expect(aparelho.id).toBe(SUB_ID);
      expect(aparelho.endpoint).toBe(ENDPOINT);
    });

    it('lista só os aparelhos da pessoa, com a última entrega @spec:AC-335', async () => {
      const aparelhos = await service.list(vendedor);

      expect(prisma.pushSubscription.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tenantId: TENANT_ID, userId: USER_ID },
        }),
      );
      expect(aparelhos).toHaveLength(1);
      expect(aparelhos[0].endpoint).toBe(ENDPOINT);
      expect(aparelhos[0].last_delivery).toMatchObject({
        status: 'SENT',
        http_status: 201,
      });
    });

    it('remove o próprio aparelho @spec:AC-330', async () => {
      const resultado = await service.remove(vendedor, SUB_ID);

      expect(prisma.pushSubscription.delete).toHaveBeenCalledWith({
        where: { id: SUB_ID },
      });
      expect(resultado.removed).toBe(true);
    });

    it('recusa remover o aparelho de outra pessoa @spec:AC-335', async () => {
      prisma.pushSubscription.findFirst.mockResolvedValue(null);

      const erro = await catchBusinessError(
        service.remove(vendedor, OUTRA_SUB_ID),
      );

      expect(erro.getStatus()).toBe(404);
      expect(prisma.pushSubscription.delete).not.toHaveBeenCalled();
    });
  });

  describe('envio', () => {
    it('envia o aviso declarativo e registra a entrega @spec:AC-328', async () => {
      const resultados = await service.dispatch({
        tenantId: TENANT_ID,
        userId: USER_ID,
        title: 'Reunião em 30 minutos',
        body: 'Solar Villa · 14:00',
        link: '/agenda',
        notificationId: NOTIFICACAO_ID,
      });

      const payload = JSON.parse(
        sender.send.mock.calls[0][1] as string,
      ) as Record<string, never>;

      expect(payload.web_push).toBe(8030);
      expect(payload.notification).toMatchObject({
        title: 'Reunião em 30 minutos',
        body: 'Solar Villa · 14:00',
        navigate: 'https://teste.kingdevtec.com/agenda',
      });
      expect(prisma.pushDelivery.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'SENT',
            httpStatus: 201,
            endpointHost: 'fcm.googleapis.com',
          }),
        }),
      );
      expect(resultados[0]).toMatchObject({ status: 'SENT', http_status: 201 });
    });

    it('leva no payload o número de não lidas para o selo do ícone @spec:AC-356', async () => {
      await service.dispatch({
        tenantId: TENANT_ID,
        userId: USER_ID,
        title: 'Reunião em 30 minutos',
      });

      expect(prisma.notification.count).toHaveBeenCalledWith({
        where: { tenantId: TENANT_ID, userId: USER_ID, readAt: null },
      });

      const payload = JSON.parse(
        sender.send.mock.calls[0][1] as string,
      ) as { app_badge: number; notification: { app_badge: number } };

      // No topo (WebKit atual) e dentro de `notification` (WebKit 18.4).
      expect(payload.app_badge).toBe(4);
      expect(payload.notification.app_badge).toBe(4);
    });

    it('descarta a assinatura revogada e registra a falha @spec:AC-329', async () => {
      sender.send.mockRejectedValue(
        Object.assign(new Error('Gone'), { statusCode: 410 }),
      );

      const resultados = await service.dispatch({
        tenantId: TENANT_ID,
        userId: USER_ID,
        title: 'Reunião em 30 minutos',
      });

      expect(prisma.pushSubscription.delete).toHaveBeenCalledWith({
        where: { id: SUB_ID },
      });
      expect(prisma.pushDelivery.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'FAILED',
            httpStatus: 410,
            errorMessage: 'Gone',
          }),
        }),
      );
      expect(resultados[0]).toMatchObject({
        status: 'FAILED',
        http_status: 410,
      });
    });

    it('devolve o resultado do teste por aparelho @spec:AC-333', async () => {
      prisma.pushSubscription.findMany.mockResolvedValue([
        assinatura(),
        assinatura({
          id: OUTRA_SUB_ID,
          endpoint: 'https://web.push.apple.com/abc',
        }),
      ]);
      sender.send
        .mockResolvedValueOnce({ statusCode: 201 })
        .mockRejectedValueOnce(
          Object.assign(new Error('BadJwtToken'), { statusCode: 403 }),
        );

      const resultados = await service.sendTest(vendedor);

      expect(resultados).toHaveLength(2);
      expect(resultados[0]).toMatchObject({ status: 'SENT', http_status: 201 });
      expect(resultados[1]).toMatchObject({
        status: 'FAILED',
        http_status: 403,
        error_message: 'BadJwtToken',
        endpoint_host: 'web.push.apple.com',
      });
      // Assinatura recusada com 403 não é revogada: continua na lista.
      expect(prisma.pushSubscription.delete).not.toHaveBeenCalled();
    });
  });

  describe('servidor sem chave de envio', () => {
    beforeEach(() => {
      estado.env = { FRONTEND_URL: 'https://teste.kingdevtec.com' };
    });

    it('expõe o push desligado e recusa o teste @spec:AC-331', async () => {
      expect(service.publicKey()).toEqual({ public_key: null, enabled: false });

      const erro = await catchBusinessError(service.sendTest(vendedor));

      expect(erro.getStatus()).toBe(503);
      expect(sender.send).not.toHaveBeenCalled();
    });

    it('não envia nada e não derruba a notificação @spec:AC-331', async () => {
      const resultados = await service.dispatch({
        tenantId: TENANT_ID,
        userId: USER_ID,
        title: 'Reunião em 30 minutos',
      });

      expect(resultados).toEqual([]);
      expect(sender.send).not.toHaveBeenCalled();
    });
  });
});
