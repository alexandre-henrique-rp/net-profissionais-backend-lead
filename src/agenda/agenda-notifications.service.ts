import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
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
}

interface EventoComParticipantes {
  id: string;
  ownerUserId: string;
  notifyClient: boolean;
  participants: { userId: string }[];
}

/**
 * Notificações de um evento da agenda.
 *
 * A preferência é **por pessoa**: desligar afeta só quem desligou — o dono e os
 * demais participantes continuam recebendo. Sem linha, vale o padrão ligado.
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

    return { enabled: dto.enabled, notify_client: evento.notifyClient };
  }

  // ------------------------------------------------------------------ interno

  private async loadEvent(
    user: AuthUser,
    eventId: string,
  ): Promise<EventoComParticipantes> {
    const evento = await this.prisma.agendaEvent.findFirst({
      where: { id: eventId, tenantId: user.tenantId },
      select: {
        id: true,
        ownerUserId: true,
        notifyClient: true,
        participants: { select: { userId: true } },
      },
    });

    if (!evento) {
      throw new BusinessException(
        404,
        AGENDA_NOTIFICATION_ERROR_CODES.eventNotFound,
        'Evento não encontrado nesta corporação.',
      );
    }

    const isAdmin = user.operationalRole === 'ADMIN';
    const isOwner = evento.ownerUserId === user.userId;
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
