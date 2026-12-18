import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AgendaScopeValue } from './dto/agenda-event.dto.js';
import type { UpdateAgendaNotificationDto } from './dto/agenda-notification.dto.js';

/** Erros de contrato das notificações do evento. */
export const AGENDA_NOTIFICATION_ERROR_CODES = {
  eventNotFound: 'EVENT_NOT_FOUND',
  forbidden: 'FORBIDDEN',
} as const;

/** A minha preferência no evento + a flag do cliente. */
export interface AgendaNotificationPreference {
  /** A minha escolha: vale para o app e para o e-mail. */
  enabled: boolean;
  /** O cliente do lead recebe o lembrete? Decide o dono ou um Administrador. */
  notify_client: boolean;
  /**
   * E-mail do contato principal do lead — é para onde o lembrete do cliente
   * vai. `null` quando o evento não tem lead ou o contato principal não tem
   * e-mail. A tela mostra o endereço ou o aviso "cliente sem e-mail".
   */
  client_email: string | null;
}

interface EventoComParticipantes {
  id: string;
  ownerUserId: string;
  scope?: AgendaScopeValue;
  notifyClient: boolean;
  participants: { userId: string }[];
  tenantLead: { lead: { contacts: { email: string | null }[] } } | null;
}

/**
 * Notificações de um evento da agenda.
 *
 * A preferência é **por pessoa**: desligar afeta só quem desligou — o dono e os
 * demais participantes continuam recebendo. Sem linha, vale o padrão ligado.
 *
 * O e-mail do cliente vem junto porque a tela precisa mostrá-lo ao lado do
 * toggle: a ficha do lead (`GET /leads/:id`) é restrita ao vendedor da
 * carteira e responderia 403 para os outros participantes do evento.
 */
@Injectable()
export class AgendaNotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /** `GET /agenda/:id/notifications` — a minha preferência e a flag do cliente. */
  async get(
    user: AuthUser,
    eventId: string,
  ): Promise<AgendaNotificationPreference> {
    const evento = await this.loadEvent(user, eventId);

    const preferencia =
      await this.prisma.agendaEventNotificationSetting.findFirst({
        where: { eventId: evento.id, userId: user.userId },
        select: { enabled: true },
      });

    return {
      enabled: preferencia?.enabled ?? true,
      notify_client: evento.notifyClient,
      client_email: clientEmail(evento),
    };
  }

  /** `PATCH /agenda/:id/notifications` — mexe só na minha preferência. */
  async update(
    user: AuthUser,
    eventId: string,
    dto: UpdateAgendaNotificationDto,
  ): Promise<AgendaNotificationPreference> {
    const evento = await this.loadEvent(user, eventId);

    await this.prisma.agendaEventNotificationSetting.upsert({
      where: { eventId_userId: { eventId: evento.id, userId: user.userId } },
      update: { enabled: dto.enabled },
      create: { eventId: evento.id, userId: user.userId, enabled: dto.enabled },
    });

    return {
      enabled: dto.enabled,
      notify_client: evento.notifyClient,
      client_email: clientEmail(evento),
    };
  }

  // ------------------------------------------------------------------ interno

  private async loadEvent(
    user: AuthUser,
    eventId: string,
  ): Promise<EventoComParticipantes> {
    const evento = await this.prisma.agendaEvent.findFirst({
      where: { id: eventId, tenantId: user.tenantId, deletedAt: null },
      select: {
        id: true,
        ownerUserId: true,
        scope: true,
        notifyClient: true,
        participants: { select: { userId: true } },
        tenantLead: {
          select: {
            lead: {
              select: {
                contacts: {
                  where: { isPrimary: true, email: { not: null } },
                  select: { email: true },
                  take: 1,
                },
              },
            },
          },
        },
      },
    });

    if (!evento) {
      throw new BusinessException(
        404,
        AGENDA_NOTIFICATION_ERROR_CODES.eventNotFound,
        'Evento não encontrado nesta corporação.',
      );
    }

    const scope: AgendaScopeValue = evento.scope ?? 'GENERAL';

    if (scope === 'GENERAL' && user.operationalRole === 'FINANCEIRO') {
      throw new BusinessException(
        403,
        AGENDA_NOTIFICATION_ERROR_CODES.forbidden,
        'O perfil Financeiro não tem acesso à agenda geral.',
      );
    }

    const isOwner = evento.ownerUserId === user.userId;

    if (scope === 'PERSONAL') {
      if (!isOwner) {
        throw new BusinessException(
          403,
          AGENDA_NOTIFICATION_ERROR_CODES.forbidden,
          'Você não pode acessar notificações da agenda pessoal de outro usuário.',
        );
      }

      return evento;
    }

    const isAdmin = user.operationalRole === 'ADMIN';
    const isParticipant = evento.participants.some(
      (participante) => participante.userId === user.userId,
    );

    if (!isAdmin && !isOwner && !isParticipant) {
      throw new BusinessException(
        403,
        AGENDA_NOTIFICATION_ERROR_CODES.forbidden,
        'Só o dono, os participantes ou o Administrador podem ver as notificações deste evento.',
      );
    }

    return evento;
  }
}

/** E-mail do contato principal do lead (a consulta já traz só quem tem e-mail). */
function clientEmail(evento: EventoComParticipantes): string | null {
  return evento.tenantLead?.lead.contacts[0]?.email ?? null;
}
