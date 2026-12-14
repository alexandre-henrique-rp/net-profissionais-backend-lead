import type { AuthUser } from '../common/auth/auth.types.js';
import { PushAdminController } from './push-admin.controller.js';
import type { PushAdminService } from './push-admin.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';

const administrador: AuthUser = {
  userId: '77777777-7777-4777-8777-777777777777',
  tenantId: TENANT_ID,
  sessionId: 'sess-1',
  role: 'ADMIN',
  operationalRole: 'ADMIN',
};

describe('PushAdminController', () => {
  let admin: {
    recipients: ReturnType<typeof vi.fn>;
    send: ReturnType<typeof vi.fn>;
  };
  let controller: PushAdminController;

  beforeEach(() => {
    admin = {
      recipients: vi
        .fn()
        .mockResolvedValue([
          {
            user_id: USER_ID,
            name: 'Ana Vendedora',
            can_receive: true,
            devices: [],
          },
        ]),
      send: vi
        .fn()
        .mockResolvedValue({ notification: { id: 'ntf-1' }, deliveries: [] }),
    };

    controller = new PushAdminController(admin as unknown as PushAdminService);
  });

  it('devolve os destinatários do Administrador @spec:AC-346', async () => {
    const lista = await controller.recipients(administrador);

    expect(admin.recipients).toHaveBeenCalledWith(administrador);
    expect(lista[0]).toMatchObject({ user_id: USER_ID, can_receive: true });
  });

  it('envia o aviso personalizado @spec:AC-347', async () => {
    const dto = {
      user_id: USER_ID,
      title: 'Reunião confirmada',
      body: 'O cliente confirmou o horário das 14h.',
    };

    const resposta = await controller.send(dto, administrador);

    expect(admin.send).toHaveBeenCalledWith(administrador, dto);
    expect(resposta.notification.id).toBe('ntf-1');
  });
});
