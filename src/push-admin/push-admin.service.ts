import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import {
  NOTIFICATION_TYPES,
  NotificationsService,
  type NotificationResponse,
} from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  PushService,
  type PushDeliveryResponse,
  type PushDispatchResult,
} from '../push/push.service.js';
import type { SendPushDto } from './dto/send-push.dto.js';

/** Erros de contrato do envio personalizado. */
export const PUSH_ADMIN_ERROR_CODES = {
  forbidden: 'FORBIDDEN',
  userNotFound: 'USER_NOT_FOUND',
  noDevice: 'PUSH_NO_DEVICE',
} as const;

/** Um aparelho da pessoa, com a última entrega. */
export interface PushRecipientDevice {
  id: string;
  platform: string;
  last_delivery: PushDeliveryResponse | null;
}

/** Pessoa que pode (ou não) receber aviso no aparelho. */
export interface PushRecipientResponse {
  user_id: string;
  name: string;
  email: string;
  operational_role: string;
  /** `true` quando a pessoa tem pelo menos um aparelho registrado. */
  can_receive: boolean;
  devices: PushRecipientDevice[];
}

/** Resposta do envio: a notificação do sino e o resultado por aparelho. */
export interface SendPushResponse {
  notification: NotificationResponse;
  deliveries: PushDispatchResult[];
}

/** Quantidade de entregas lidas para montar a última de cada aparelho. */
const LIMITE_DE_ENTREGAS = 500;

/**
 * Administração do aviso no aparelho: quem pode receber e envio personalizado.
 *
 * A checagem de Administrador fica **aqui** (e não só no guard) para que a
 * regra seja testável e valha para qualquer chamador do serviço.
 */
@Injectable()
export class PushAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
    private readonly notifications: NotificationsService,
  ) {}

  /** `GET /push-admin/recipients` — as pessoas ativas e os aparelhos de cada uma. */
  async recipients(user: AuthUser): Promise<PushRecipientResponse[]> {
    this.assertAdmin(user);

    const pessoas = await this.prisma.user.findMany({
      where: { tenantId: user.tenantId, status: 'ACTIVE' },
      select: { id: true, name: true, email: true, operationalRole: true },
      orderBy: { name: 'asc' },
    });

    if (pessoas.length === 0) {
      return [];
    }

    const assinaturas = await this.prisma.pushSubscription.findMany({
      where: { tenantId: user.tenantId },
      select: { id: true, userId: true, platform: true },
    });

    const entregas = await this.prisma.pushDelivery.findMany({
      where: { tenantId: user.tenantId },
      orderBy: { createdAt: 'desc' },
      take: LIMITE_DE_ENTREGAS,
    });

    const ultimaPorAparelho = new Map<string, PushDeliveryResponse>();

    for (const entrega of entregas) {
      if (
        !entrega.subscriptionId ||
        ultimaPorAparelho.has(entrega.subscriptionId)
      ) {
        continue;
      }

      ultimaPorAparelho.set(entrega.subscriptionId, {
        status: entrega.status,
        http_status: entrega.httpStatus,
        error_message: entrega.errorMessage,
        endpoint_host: entrega.endpointHost,
        created_at: entrega.createdAt,
      });
    }

    const aparelhosPorPessoa = new Map<string, PushRecipientDevice[]>();

    for (const assinatura of assinaturas) {
      const lista = aparelhosPorPessoa.get(assinatura.userId) ?? [];

      lista.push({
        id: assinatura.id,
        platform: assinatura.platform,
        last_delivery: ultimaPorAparelho.get(assinatura.id) ?? null,
      });

      aparelhosPorPessoa.set(assinatura.userId, lista);
    }

    return pessoas.map((pessoa) => {
      const devices = aparelhosPorPessoa.get(pessoa.id) ?? [];

      return {
        user_id: pessoa.id,
        name: pessoa.name,
        email: pessoa.email,
        operational_role: pessoa.operationalRole,
        can_receive: devices.length > 0,
        devices,
      };
    });
  }

  /**
   * `POST /push-admin/send` — aviso personalizado para uma pessoa.
   *
   * Cria a notificação do sino **sem** o disparo automático e envia de forma
   * síncrona: a resposta precisa trazer o resultado por aparelho, e o
   * `NotificationsService.create()` já dispara o push sozinho.
   */
  async send(user: AuthUser, dto: SendPushDto): Promise<SendPushResponse> {
    this.assertAdmin(user);

    const alvo = await this.prisma.user.findFirst({
      where: { id: dto.user_id, tenantId: user.tenantId, status: 'ACTIVE' },
      select: { id: true },
    });

    if (!alvo) {
      throw new BusinessException(
        404,
        PUSH_ADMIN_ERROR_CODES.userNotFound,
        'Pessoa não encontrada nesta corporação.',
      );
    }

    const aparelhos = await this.prisma.pushSubscription.count({
      where: { tenantId: user.tenantId, userId: alvo.id },
    });

    if (aparelhos === 0) {
      throw new BusinessException(
        422,
        PUSH_ADMIN_ERROR_CODES.noDevice,
        'Esta pessoa não tem aparelho registrado para receber aviso.',
      );
    }

    const link = dto.link ?? '/notificacoes';

    const notification = await this.notifications.create(
      {
        tenantId: user.tenantId,
        userId: alvo.id,
        type: NOTIFICATION_TYPES.adminPush,
        title: dto.title,
        body: dto.body,
        link,
      },
      { push: false },
    );

    const deliveries = await this.push.dispatch({
      tenantId: user.tenantId,
      userId: alvo.id,
      title: dto.title,
      body: dto.body,
      link,
      notificationId: notification.id,
    });

    return { notification, deliveries };
  }

  /** Só o Administrador lista e envia. */
  private assertAdmin(user: AuthUser): void {
    if (user.operationalRole !== 'ADMIN') {
      throw new BusinessException(
        403,
        PUSH_ADMIN_ERROR_CODES.forbidden,
        'Só o Administrador pode enviar aviso personalizado.',
      );
    }
  }
}
