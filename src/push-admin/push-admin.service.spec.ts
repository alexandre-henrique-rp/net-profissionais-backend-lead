import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { PushService } from '../push/push.service.js';
import { PushAdminService } from './push-admin.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const OUTRO_USUARIO_ID = '33333333-3333-4333-8333-333333333333';
const SUB_ID = '44444444-4444-4444-8444-444444444444';
const NOTIFICACAO_ID = '66666666-6666-4666-8666-666666666666';

const administrador: AuthUser = {
  userId: '77777777-7777-4777-8777-777777777777',
  tenantId: TENANT_ID,
  sessionId: 'sess-1',
  role: 'ADMIN',
  operationalRole: 'ADMIN',
};

const vendedor: AuthUser = {
  ...administrador,
  userId: USER_ID,
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

const DTO = {
  user_id: USER_ID,
  title: 'Reunião confirmada',
  body: 'O cliente confirmou o horário das 14h.',
};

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

describe('PushAdminService', () => {
  let prisma: {
    user: { findMany: ReturnType<typeof vi.fn>; findFirst: ReturnType<typeof vi.fn> };
    pushSubscription: {
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
    };
    pushDelivery: { findMany: ReturnType<typeof vi.fn> };
  };
  let push: { dispatch: ReturnType<typeof vi.fn> };
  let notifications: { create: ReturnType<typeof vi.fn> };
  let service: PushAdminService;

  beforeEach(() => {
    prisma = {
      user: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: USER_ID,
            name: 'Ana Vendedora',
            email: 'ana@netprofissional.com.br',
            operationalRole: 'VENDEDOR',
          },
          {
            id: OUTRO_USUARIO_ID,
            name: 'Bruno Captador',
            email: 'bruno@netprofissional.com.br',
            operationalRole: 'CAPTADOR',
          },
        ]),
        findFirst: vi.fn().mockResolvedValue({ id: USER_ID }),
      },
      pushSubscription: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            { id: SUB_ID, userId: USER_ID, platform: 'android' },
          ]),
        count: vi.fn().mockResolvedValue(1),
      },
      pushDelivery: {
        findMany: vi.fn().mockResolvedValue([
          {
            subscriptionId: SUB_ID,
            status: 'SENT',
            httpStatus: 201,
            errorMessage: null,
            endpointHost: 'fcm.googleapis.com',
            createdAt: new Date('2026-12-14T11:00:00.000Z'),
          },
        ]),
      },
    };

    push = {
      dispatch: vi
        .fn()
        .mockResolvedValue([
          {
            subscription_id: SUB_ID,
            endpoint_host: 'fcm.googleapis.com',
            status: 'SENT',
            http_status: 201,
            error_message: null,
          },
        ]),
    };

    notifications = {
      create: vi.fn().mockResolvedValue({
        id: NOTIFICACAO_ID,
        type: 'ADMIN_PUSH',
        title: DTO.title,
        body: DTO.body,
        link: '/notificacoes',
        read_at: null,
        created_at: new Date('2026-12-14T12:00:00.000Z'),
      }),
    };

    service = new PushAdminService(
      prisma as unknown as PrismaService,
      push as unknown as PushService,
      notifications as unknown as NotificationsService,
    );
  });

  it('lista as pessoas ativas com aparelhos e última entrega @spec:AC-346', async () => {
    const lista = await service.recipients(administrador);

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: TENANT_ID, status: 'ACTIVE' },
      }),
    );
    expect(lista).toHaveLength(2);

    const comAparelho = lista.find((item) => item.user_id === USER_ID);
    const semAparelho = lista.find((item) => item.user_id === OUTRO_USUARIO_ID);

    expect(comAparelho?.can_receive).toBe(true);
    expect(comAparelho?.devices[0]).toMatchObject({
      platform: 'android',
      last_delivery: { status: 'SENT', http_status: 201 },
    });
    expect(semAparelho?.can_receive).toBe(false);
    expect(semAparelho?.devices).toEqual([]);
  });

  it('cria a notificação sem disparo automático e devolve o resultado por aparelho @spec:AC-347', async () => {
    const resposta = await service.send(administrador, DTO);

    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: TENANT_ID,
        userId: USER_ID,
        type: 'ADMIN_PUSH',
        title: DTO.title,
        body: DTO.body,
        link: '/notificacoes',
      }),
      { push: false },
    );
    expect(push.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        title: DTO.title,
        notificationId: NOTIFICACAO_ID,
      }),
    );
    expect(resposta.notification.id).toBe(NOTIFICACAO_ID);
    expect(resposta.deliveries).toHaveLength(1);
    expect(resposta.deliveries[0]).toMatchObject({
      status: 'SENT',
      http_status: 201,
    });
  });

  it('recusa o envio para quem não tem aparelho e não cria notificação @spec:AC-348', async () => {
    prisma.pushSubscription.count.mockResolvedValue(0);

    const erro = await catchBusinessError(service.send(administrador, DTO));

    expect(erro.getStatus()).toBe(422);
    expect(erro.code).toBe('PUSH_NO_DEVICE');
    expect(notifications.create).not.toHaveBeenCalled();
    expect(push.dispatch).not.toHaveBeenCalled();
  });

  it('recusa listar e enviar para quem não é Administrador @spec:AC-349', async () => {
    const erroLista = await catchBusinessError(service.recipients(vendedor));
    const erroEnvio = await catchBusinessError(service.send(vendedor, DTO));

    expect(erroLista.getStatus()).toBe(403);
    expect(erroEnvio.getStatus()).toBe(403);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('recusa pessoa que não é da corporação @spec:AC-350', async () => {
    prisma.user.findFirst.mockResolvedValue(null);

    const erro = await catchBusinessError(service.send(administrador, DTO));

    expect(erro.getStatus()).toBe(404);
    expect(notifications.create).not.toHaveBeenCalled();
    expect(push.dispatch).not.toHaveBeenCalled();
  });
});
