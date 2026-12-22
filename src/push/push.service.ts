import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  sendNotification,
  type PushSubscription as WebPushSubscription,
  type RequestOptions,
} from 'web-push';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Resultado de uma tentativa de envio ao serviço de push. */
export interface PushSendResult {
  statusCode: number;
}

/**
 * Quem fala com o serviço de push.
 *
 * Fica atrás de uma interface porque o teste precisa simular o FCM/APNs sem
 * rede: o `PushService` só conhece este contrato.
 */
export interface PushSender {
  send(
    subscription: WebPushSubscription,
    payload: string,
    options: RequestOptions,
  ): Promise<PushSendResult>;
}

/** Token de injeção do remetente. */
export const PUSH_SENDER = 'PUSH_SENDER';

/** Remetente de produção: a biblioteca `web-push`. */
export function createWebPushSender(): PushSender {
  return {
    async send(subscription, payload, options) {
      const resultado = await sendNotification(subscription, payload, options);

      return { statusCode: resultado.statusCode };
    },
  };
}

/** Erros de contrato do push. */
export const PUSH_ERROR_CODES = {
  subscriptionNotFound: 'PUSH_SUBSCRIPTION_NOT_FOUND',
  notConfigured: 'PUSH_NOT_CONFIGURED',
} as const;

/** Aparelho como a tela exibe. */
export interface PushDeviceResponse {
  id: string;
  endpoint: string;
  platform: string;
  user_agent: string | null;
  created_at: Date;
  last_delivery: PushDeliveryResponse | null;
}

/** Uma entrega registrada. */
export interface PushDeliveryResponse {
  status: string;
  http_status: number | null;
  error_message: string | null;
  endpoint_host: string;
  created_at: Date;
}

/** Resultado de um envio, por aparelho. */
export interface PushDispatchResult {
  subscription_id: string;
  endpoint_host: string;
  status: string;
  http_status: number | null;
  error_message: string | null;
}

/** O que o push precisa saber para montar o aviso. */
export interface PushDispatchInput {
  tenantId: string;
  userId: string;
  title: string;
  body?: string | null;
  link?: string | null;
  notificationId?: string | null;
}

/** Tempo que o serviço de push guarda o aviso para um aparelho offline. */
const TTL_SEGUNDOS = 24 * 60 * 60;

/** Tempo máximo de espera pela resposta do serviço de push. */
const TIMEOUT_MS = 10_000;

/** Identificador do aviso declarativo (RFC 8030). */
const WEB_PUSH_DECLARATIVO = 8030;

/** Guarda no máximo esta quantidade de caracteres da mensagem de erro. */
const ERRO_MAX = 500;

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(PUSH_SENDER) private readonly sender: PushSender,
  ) {}

  /** `GET /push/vapid-public-key` — a chave pública e se o envio está ligado. */
  publicKey(): { public_key: string | null; enabled: boolean } {
    const configuracao = this.configuracao();

    return {
      public_key: configuracao?.publicKey ?? null,
      enabled: configuracao !== null,
    };
  }

  /**
   * `POST /push/subscriptions` — registra (ou atualiza) o aparelho da pessoa.
   *
   * O `endpoint` é único: se o mesmo aparelho já estava registrado, ele passa a
   * ser da conta que acabou de assinar — é o comportamento certo, porque a
   * assinatura pertence ao navegador e não à sessão.
   */
  async subscribe(
    user: AuthUser,
    dto: { endpoint: string; keys: { p256dh: string; auth: string }; platform?: string },
    userAgent?: string,
  ): Promise<PushDeviceResponse> {
    const platform = dto.platform ?? detectarPlataforma(userAgent);

    const assinatura = await this.prisma.pushSubscription.upsert({
      where: { endpoint: dto.endpoint },
      create: {
        tenantId: user.tenantId,
        userId: user.userId,
        endpoint: dto.endpoint,
        p256dh: dto.keys.p256dh,
        auth: dto.keys.auth,
        platform,
        userAgent: userAgent ?? null,
      },
      update: {
        tenantId: user.tenantId,
        userId: user.userId,
        p256dh: dto.keys.p256dh,
        auth: dto.keys.auth,
        platform,
        userAgent: userAgent ?? null,
      },
    });

    return {
      id: assinatura.id,
      endpoint: assinatura.endpoint,
      platform: assinatura.platform,
      user_agent: assinatura.userAgent,
      created_at: assinatura.createdAt,
      last_delivery: null,
    };
  }

  /** `GET /push/subscriptions` — os aparelhos da pessoa, com a última entrega. */
  async list(user: AuthUser): Promise<PushDeviceResponse[]> {
    const assinaturas = await this.prisma.pushSubscription.findMany({
      where: { tenantId: user.tenantId, userId: user.userId },
      orderBy: { createdAt: 'desc' },
    });

    if (assinaturas.length === 0) {
      return [];
    }

    const entregas = await this.prisma.pushDelivery.findMany({
      where: { tenantId: user.tenantId, userId: user.userId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    const ultimaPorAparelho = new Map<string, PushDeliveryResponse>();

    for (const entrega of entregas) {
      if (!entrega.subscriptionId || ultimaPorAparelho.has(entrega.subscriptionId)) {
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

    return assinaturas.map((assinatura) => ({
      id: assinatura.id,
      endpoint: assinatura.endpoint,
      platform: assinatura.platform,
      user_agent: assinatura.userAgent,
      created_at: assinatura.createdAt,
      last_delivery: ultimaPorAparelho.get(assinatura.id) ?? null,
    }));
  }

  /** `DELETE /push/subscriptions/:id` — tira o aparelho da lista da pessoa. */
  async remove(user: AuthUser, id: string): Promise<{ removed: true }> {
    const assinatura = await this.prisma.pushSubscription.findFirst({
      where: { id, tenantId: user.tenantId, userId: user.userId },
      select: { id: true },
    });

    if (!assinatura) {
      throw new BusinessException(
        404,
        PUSH_ERROR_CODES.subscriptionNotFound,
        'Aparelho não encontrado.',
      );
    }

    await this.prisma.pushSubscription.delete({ where: { id } });

    return { removed: true };
  }

  /**
   * `POST /push/test` — envia um aviso de teste e devolve o resultado por
   * aparelho.
   *
   * É o caminho que transforma "não chegou" em causa visível: o status HTTP e a
   * mensagem do serviço de push voltam na resposta e ficam na lista.
   */
  async sendTest(user: AuthUser): Promise<PushDispatchResult[]> {
    if (!this.configuracao()) {
      throw new BusinessException(
        503,
        PUSH_ERROR_CODES.notConfigured,
        'O envio de avisos para o aparelho não está configurado neste servidor.',
      );
    }

    return this.dispatch({
      tenantId: user.tenantId,
      userId: user.userId,
      title: 'Teste de notificação',
      body: 'Se você está vendo isto, o aparelho está registrado.',
      link: '/notificacoes',
    });
  }

  /**
   * Envia o aviso para todos os aparelhos da pessoa e registra cada entrega.
   *
   * Sem chave configurada, não faz nada (e avisa no log): o recurso é opcional
   * e a notificação continua chegando pelo sino.
   */
  async dispatch(input: PushDispatchInput): Promise<PushDispatchResult[]> {
    const configuracao = this.configuracao();

    if (!configuracao) {
      this.logger.warn(
        'Push desligado: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT não estão configuradas.',
      );

      return [];
    }

    const assinaturas = await this.prisma.pushSubscription.findMany({
      where: { tenantId: input.tenantId, userId: input.userId },
    });

    if (assinaturas.length === 0) {
      return [];
    }

    const naoLidas = await this.prisma.notification.count({
      where: {
        tenantId: input.tenantId,
        userId: input.userId,
        readAt: null,
      },
    });

    const payload = JSON.stringify(montarPayload(input, naoLidas));
    const resultados: PushDispatchResult[] = [];

    for (const assinatura of assinaturas) {
      resultados.push(
        await this.enviar(configuracao, assinatura, payload, input),
      );
    }

    return resultados;
  }

  /** Uma tentativa: envia, registra a entrega e descarta assinatura revogada. */
  private async enviar(
    configuracao: { subject: string; publicKey: string; privateKey: string },
    assinatura: {
      id: string;
      endpoint: string;
      p256dh: string;
      auth: string;
    },
    payload: string,
    input: PushDispatchInput,
  ): Promise<PushDispatchResult> {
    const endpointHost = hostDoEndpoint(assinatura.endpoint);

    let status = 'SENT';
    let httpStatus: number | null = null;
    let errorMessage: string | null = null;

    try {
      const resultado = await this.sender.send(
        {
          endpoint: assinatura.endpoint,
          keys: { p256dh: assinatura.p256dh, auth: assinatura.auth },
        },
        payload,
        {
          vapidDetails: configuracao,
          TTL: TTL_SEGUNDOS,
          urgency: 'high',
          timeout: TIMEOUT_MS,
          // O `topic` colapsa duplicatas no aparelho e tem no máximo 32
          // caracteres — o id sem traços cabe exatamente.
          ...(input.notificationId
            ? { topic: input.notificationId.replace(/-/g, '') }
            : {}),
        },
      );

      httpStatus = resultado.statusCode;
    } catch (erro) {
      status = 'FAILED';
      httpStatus = statusDoErro(erro);
      errorMessage = mensagemDoErro(erro);
    }

    await this.prisma.pushDelivery.create({
      data: {
        tenantId: input.tenantId,
        userId: input.userId,
        subscriptionId: assinatura.id,
        notificationId: input.notificationId ?? null,
        title: input.title,
        status,
        httpStatus,
        errorMessage,
        endpointHost,
      },
    });

    // 404 e 410 são a resposta do serviço de push para "essa assinatura não
    // existe mais": o aparelho foi desinstalado, limpou os dados ou revogou.
    if (status === 'FAILED' && (httpStatus === 404 || httpStatus === 410)) {
      await this.prisma.pushSubscription
        .delete({ where: { id: assinatura.id } })
        .catch(() => undefined);
    }

    return {
      subscription_id: assinatura.id,
      endpoint_host: endpointHost,
      status,
      http_status: httpStatus,
      error_message: errorMessage,
    };
  }

  /** As chaves de envio, ou `null` quando o push está desligado. */
  private configuracao(): {
    subject: string;
    publicKey: string;
    privateKey: string;
  } | null {
    const config = env();

    if (
      !config.PUSH_ENABLED ||
      !config.VAPID_PUBLIC_KEY ||
      !config.VAPID_PRIVATE_KEY ||
      !config.VAPID_SUBJECT
    ) {
      return null;
    }

    return {
      subject: config.VAPID_SUBJECT,
      publicKey: config.VAPID_PUBLIC_KEY,
      privateKey: config.VAPID_PRIVATE_KEY,
    };
  }
}

/**
 * Aviso no formato **declarativo** (`web_push: 8030`).
 *
 * O iOS 18.4+ mostra o aviso sem acordar o service worker; nos outros
 * navegadores a mesma mensagem cai no `push` do service worker, que lê
 * `notification` e chama `showNotification`. Um envio só, dois caminhos.
 */
function montarPayload(
  input: PushDispatchInput,
  naoLidas: number,
): Record<string, unknown> {
  const navigate = montarNavegacao(input.link);

  return {
    web_push: WEB_PUSH_DECLARATIVO,
    notification: {
      title: input.title,
      ...(input.body ? { body: input.body } : {}),
      navigate,
      tag: input.notificationId ?? 'netprofissional',
      // O WebKit 18.4 lia o selo daqui de dentro; as versões atuais leem do
      // topo. Mandar nos dois lugares cobre as duas.
      app_badge: naoLidas,
      data: {
        notification_id: input.notificationId ?? null,
        url: navigate,
        unread_count: naoLidas,
      },
    },
    // Selo do ícone do app (iOS 18.4+ aplica sozinho; nos outros o service
    // worker chama `setAppBadge`). É o valor absoluto de não lidas: push pode
    // chegar fora de ordem ou duplicado, e incremento se perde.
    app_badge: naoLidas,
  };
}

/** URL absoluta do destino — o navegador recusa caminho relativo. */
function montarNavegacao(link?: string | null): string {
  const base = env().FRONTEND_URL.replace(/\/+$/, '');
  const caminho = link && link.startsWith('/') ? link : '/notificacoes';

  return `${base}${caminho}`;
}

/** Host do endpoint — mostra para qual serviço de push o aviso foi. */
function hostDoEndpoint(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return 'desconhecido';
  }
}

/** Plataforma a partir do `User-Agent`, quando o cliente não informa. */
function detectarPlataforma(userAgent?: string): string {
  const agente = (userAgent ?? '').toLowerCase();

  if (agente === '') return 'unknown';
  if (/iphone|ipad|ipod/.test(agente)) return 'ios';
  if (/android/.test(agente)) return 'android';

  return 'desktop';
}

/** Status HTTP devolvido pelo serviço de push, quando o erro traz um. */
function statusDoErro(erro: unknown): number | null {
  const status = (erro as { statusCode?: unknown } | null)?.statusCode;

  return typeof status === 'number' ? status : null;
}

/** Mensagem do erro, sempre curta o bastante para caber na coluna. */
function mensagemDoErro(erro: unknown): string {
  const bruto =
    erro instanceof Error
      ? erro.message
      : typeof erro === 'string'
        ? erro
        : 'erro desconhecido';

  return bruto.length > ERRO_MAX ? bruto.slice(0, ERRO_MAX) : bruto;
}
