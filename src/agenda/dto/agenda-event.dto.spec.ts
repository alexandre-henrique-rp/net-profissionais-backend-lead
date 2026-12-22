import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateAgendaEventDto,
  UpdateAgendaEventDto,
} from './agenda-event.dto.js';

function evento(video_url?: string) {
  return plainToInstance(CreateAgendaEventDto, {
    title: 'Reunião com Solar Villa',
    starts_at: '2026-11-28T17:00:00.000Z',
    ends_at: '2026-11-28T18:00:00.000Z',
    ...(video_url !== undefined ? { video_url } : {}),
  });
}

describe('CreateAgendaEventDto', () => {
  it.each([
    'http://meet.example.com/reuniao',
    'https://meet.google.com/abc-defg-hij',
  ])(
    'aceita link de videoconferência HTTP/HTTPS: %s @spec:AC-300',
    async (videoUrl) => {
      expect(await validate(evento(videoUrl))).toEqual([]);
    },
  );

  it.each([
    'javascript:alert(1)',
    'ftp://meet.example.com/reuniao',
    'meet.google.com/abc-defg-hij',
  ])('recusa link sem HTTP/HTTPS válido: %s @spec:AC-300', async (videoUrl) => {
    const erros = await validate(evento(videoUrl));

    expect(erros).toEqual([expect.objectContaining({ property: 'video_url' })]);
  });

  it('recusa identificador inválido na lista de participantes @spec:AC-298', async () => {
    const dto = plainToInstance(CreateAgendaEventDto, {
      title: 'Reunião com Solar Villa',
      starts_at: '2026-11-28T17:00:00.000Z',
      ends_at: '2026-11-28T18:00:00.000Z',
      participant_ids: ['pessoa-de-outra-empresa'],
    });

    expect(await validate(dto)).toEqual([
      expect.objectContaining({ property: 'participant_ids' }),
    ]);
  });

  it('aceita descrição com até 500 caracteres e recusa acima de 500', async () => {
    const valida = plainToInstance(CreateAgendaEventDto, {
      title: 'Reunião com Solar Villa',
      description: 'a'.repeat(500),
      starts_at: '2026-11-28T17:00:00.000Z',
      ends_at: '2026-11-28T18:00:00.000Z',
    });
    expect(await validate(valida)).toEqual([]);

    const invalida = plainToInstance(CreateAgendaEventDto, {
      title: 'Reunião com Solar Villa',
      description: 'a'.repeat(501),
      starts_at: '2026-11-28T17:00:00.000Z',
      ends_at: '2026-11-28T18:00:00.000Z',
    });
    expect(await validate(invalida)).toEqual([
      expect.objectContaining({ property: 'description' }),
    ]);

    const atualizacaoValida = plainToInstance(UpdateAgendaEventDto, {
      description: 'b'.repeat(500),
    });
    expect(await validate(atualizacaoValida)).toEqual([]);

    const atualizacaoInvalida = plainToInstance(UpdateAgendaEventDto, {
      description: 'b'.repeat(501),
    });
    expect(await validate(atualizacaoInvalida)).toEqual([
      expect.objectContaining({ property: 'description' }),
    ]);
  });
});

describe('tipo do agendamento no DTO', () => {
  it.each(['EVENTO', 'CONTATO', 'SUPORTE', 'LEMBRETE'])(
    'aceita kind válido: %s @spec:AC-495',
    async (kind) => {
      const dto = plainToInstance(CreateAgendaEventDto, {
        title: 'Reunião com Solar Villa',
        starts_at: '2026-11-28T17:00:00.000Z',
        ends_at: '2026-11-28T18:00:00.000Z',
        kind,
      });

      expect(await validate(dto)).toEqual([]);
    },
  );

  it('recusa kind inválido na criação e na edição @spec:AC-496', async () => {
    const criacao = plainToInstance(CreateAgendaEventDto, {
      title: 'Reunião com Solar Villa',
      starts_at: '2026-11-28T17:00:00.000Z',
      ends_at: '2026-11-28T18:00:00.000Z',
      kind: 'OUTRO',
    });
    expect(await validate(criacao)).toEqual([
      expect.objectContaining({ property: 'kind' }),
    ]);

    const edicao = plainToInstance(UpdateAgendaEventDto, { kind: 'OUTRO' });
    expect(await validate(edicao)).toEqual([
      expect.objectContaining({ property: 'kind' }),
    ]);
  });
});

describe('intervalo do lembrete repetitivo no DTO', () => {
  it.each([5, 10, 15, 30, null])(
    'aceita reminder_interval_minutes: %s @spec:AC-501',
    async (intervalo) => {
      const dto = plainToInstance(CreateAgendaEventDto, {
        title: 'Ligar para cliente',
        starts_at: '2026-11-28T17:00:00.000Z',
        ends_at: '2026-11-28T18:00:00.000Z',
        reminder_interval_minutes: intervalo,
      });

      expect(await validate(dto)).toEqual([]);
    },
  );

  it.each([1, 7, 20, 60, -5])(
    'recusa intervalo fora da lista: %s @spec:AC-501',
    async (intervalo) => {
      const criacao = plainToInstance(CreateAgendaEventDto, {
        title: 'Ligar para cliente',
        starts_at: '2026-11-28T17:00:00.000Z',
        ends_at: '2026-11-28T18:00:00.000Z',
        reminder_interval_minutes: intervalo,
      });
      expect(await validate(criacao)).toEqual([
        expect.objectContaining({ property: 'reminder_interval_minutes' }),
      ]);

      const edicao = plainToInstance(UpdateAgendaEventDto, {
        reminder_interval_minutes: intervalo,
      });
      expect(await validate(edicao)).toEqual([
        expect.objectContaining({ property: 'reminder_interval_minutes' }),
      ]);
    },
  );
});
