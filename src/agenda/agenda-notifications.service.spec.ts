import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AgendaNotificationsService } from './agenda-notifications.service.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const DONO_ID = '22222222-2222-4222-8222-222222222222';
const PARTICIPANTE_ID = '33333333-3333-4333-8333-333333333333';
const ESTRANHO_ID = '44444444-4444-4444-8444-444444444444';
const ADMIN_ID = '55555555-5555-4555-8555-555555555555';
const EVENTO_ID = '66666666-6666-4666-8666-666666666666';

function sessao(
  userId: string,
  operationalRole: AuthUser['operationalRole'] = 'VENDEDOR',
): AuthUser {
  return {
    userId,
    tenantId: TENANT_ID,
    sessionId: `sess-${userId}`,
    role: operationalRole === 'ADMIN' ? 'ADMIN' : 'USUARIO',
    operationalRole,
  };
}

const dono = sessao(DONO_ID);
const participante = sessao(PARTICIPANTE_ID);
const estranho = sessao(ESTRANHO_ID);
const admin = sessao(ADMIN_ID, 'ADMIN');

/** Extrai o erro de negócio lançado (ou falha se nada foi lançado). */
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

describe('AgendaNotificationsService', () => {
  let prisma: {
    agendaEvent: { findFirst: ReturnType<typeof vi.fn> };
    agendaEventNotificationSetting: {
      findFirst: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
    };
  };
  let service: AgendaNotificationsService;

  beforeEach(() => {
    prisma = {
      agendaEvent: {
        findFirst: vi.fn(async () => ({
          id: EVENTO_ID,
          ownerUserId: DONO_ID,
          notifyClient: true,
          participants: [{ userId: PARTICIPANTE_ID }],
          tenantLead: null,
        })),
      },
      agendaEventNotificationSetting: {
        // Só o participante tem linha: ele desligou.
        findFirst: vi.fn(async ({ where }: { where: { userId: string } }) =>
          where.userId === PARTICIPANTE_ID ? { enabled: false } : null,
        ),
        upsert: vi.fn(async () => ({})),
      },
    };

    service = new AgendaNotificationsService(
      prisma as unknown as PrismaService,
    );
  });

  it('cada pessoa altera só a sua preferência @spec:AC-394', async () => {
    const doParticipante = await service.update(participante, EVENTO_ID, {
      enabled: false,
    });

    expect(prisma.agendaEventNotificationSetting.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          eventId_userId: { eventId: EVENTO_ID, userId: PARTICIPANTE_ID },
        },
        update: { enabled: false },
        create: {
          eventId: EVENTO_ID,
          userId: PARTICIPANTE_ID,
          enabled: false,
        },
      }),
    );
    expect(doParticipante).toEqual({
      enabled: false,
      notify_client: true,
      client_email: null,
    });

    // O dono não tem linha: a preferência dele continua ligada.
    const doDono = await service.get(dono, EVENTO_ID);

    expect(doDono).toEqual({
      enabled: true,
      notify_client: true,
      client_email: null,
    });
  });

  it('lê a preferência gravada e a flag do cliente @spec:AC-394', async () => {
    const preferencia = await service.get(participante, EVENTO_ID);

    expect(preferencia).toEqual({
      enabled: false,
      notify_client: true,
      client_email: null,
    });

    prisma.agendaEvent.findFirst.mockResolvedValue({
      id: EVENTO_ID,
      ownerUserId: DONO_ID,
      notifyClient: false,
      participants: [{ userId: PARTICIPANTE_ID }],
      tenantLead: null,
    });

    await expect(service.get(dono, EVENTO_ID)).resolves.toEqual({
      enabled: true,
      notify_client: false,
      client_email: null,
    });
  });

  it('o dono e o Administrador também têm preferência própria @spec:AC-394', async () => {
    await service.update(dono, EVENTO_ID, { enabled: false });
    await service.update(admin, EVENTO_ID, { enabled: false });

    expect(prisma.agendaEventNotificationSetting.upsert).toHaveBeenCalledTimes(
      2,
    );
    expect(
      prisma.agendaEventNotificationSetting.upsert,
    ).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { eventId_userId: { eventId: EVENTO_ID, userId: DONO_ID } },
      }),
    );
  });

  it('recusa quem não participa do evento @spec:AC-394', async () => {
    const erro = await catchBusinessError(
      service.update(estranho, EVENTO_ID, { enabled: false }),
    );

    expect(erro.getStatus()).toBe(403);
    expect(erro.code).toBe('FORBIDDEN');
    expect(prisma.agendaEventNotificationSetting.upsert).not.toHaveBeenCalled();
  });

  it('recusa evento inexistente @spec:AC-394', async () => {
    prisma.agendaEvent.findFirst.mockResolvedValue(null);

    const erro = await catchBusinessError(service.get(dono, EVENTO_ID));

    expect(erro.getStatus()).toBe(404);
    expect(erro.code).toBe('EVENT_NOT_FOUND');
  });

  it('devolve o e-mail do contato principal do lead @spec:AC-403', async () => {
    prisma.agendaEvent.findFirst.mockResolvedValue({
      id: EVENTO_ID,
      ownerUserId: DONO_ID,
      notifyClient: true,
      participants: [{ userId: PARTICIPANTE_ID }],
      tenantLead: {
        lead: { contacts: [{ email: 'contato@solarvilla.test' }] },
      },
    });

    await expect(service.get(dono, EVENTO_ID)).resolves.toEqual({
      enabled: true,
      notify_client: true,
      client_email: 'contato@solarvilla.test',
    });

    // A escrita devolve o mesmo contrato da leitura.
    await expect(
      service.update(participante, EVENTO_ID, { enabled: false }),
    ).resolves.toEqual({
      enabled: false,
      notify_client: true,
      client_email: 'contato@solarvilla.test',
    });
  });

  it('devolve vazio sem lead ou sem e-mail no contato principal @spec:AC-403', async () => {
    prisma.agendaEvent.findFirst.mockResolvedValue({
      id: EVENTO_ID,
      ownerUserId: DONO_ID,
      notifyClient: true,
      participants: [{ userId: PARTICIPANTE_ID }],
      tenantLead: { lead: { contacts: [] } },
    });

    await expect(service.get(dono, EVENTO_ID)).resolves.toMatchObject({
      client_email: null,
    });
  });

  it('busca só o contato principal com e-mail @spec:AC-403', async () => {
    await service.get(dono, EVENTO_ID);

    const consulta = prisma.agendaEvent.findFirst.mock.calls[0][0] as {
      select: {
        tenantLead: {
          select: { lead: { select: { contacts: unknown } } };
        };
      };
    };

    expect(consulta.select.tenantLead.select.lead.select.contacts).toEqual(
      expect.objectContaining({
        where: { isPrimary: true, email: { not: null } },
        take: 1,
      }),
    );
  });

  it('bloqueia Financeiro em evento geral e bloqueia Admin em evento pessoal de outro usuário', async () => {
    const financeiro: AuthUser = {
      userId: DONO_ID,
      tenantId: TENANT_ID,
      role: 'USUARIO',
      operationalRole: 'FINANCEIRO',
      sessionId: 'sess-fin',
    };

    const erroFin = await catchBusinessError(service.get(financeiro, EVENTO_ID));
    expect(erroFin.getStatus()).toBe(403);

    prisma.agendaEvent.findFirst.mockResolvedValue({
      id: EVENTO_ID,
      ownerUserId: DONO_ID,
      scope: 'PERSONAL',
      notifyClient: false,
      participants: [{ userId: DONO_ID }],
      tenantLead: null,
    });

    const erroAdminGet = await catchBusinessError(service.get(admin, EVENTO_ID));
    expect(erroAdminGet.getStatus()).toBe(403);

    const erroAdminUpdate = await catchBusinessError(
      service.update(admin, EVENTO_ID, { enabled: false }),
    );
    expect(erroAdminUpdate.getStatus()).toBe(403);
  });
});
