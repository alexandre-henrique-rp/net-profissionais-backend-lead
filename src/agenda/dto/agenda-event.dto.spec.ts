import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateAgendaEventDto } from './agenda-event.dto.js';

function evento(video_url?: string) {
  return plainToInstance(CreateAgendaEventDto, {
    title: 'Reunião com Solar Villa',
    starts_at: '2026-11-28T17:00:00.000Z',
    ends_at: '2026-11-28T18:00:00.000Z',
    ...(video_url !== undefined ? { video_url } : {}),
  });
}

describe('CreateAgendaEventDto', () => {
  it.each(['http://meet.example.com/reuniao', 'https://meet.google.com/abc-defg-hij'])(
    'aceita link de videoconferência HTTP/HTTPS: %s @spec:AC-300',
    async (videoUrl) => {
      expect(await validate(evento(videoUrl))).toEqual([]);
    },
  );

  it.each(['javascript:alert(1)', 'ftp://meet.example.com/reuniao', 'meet.google.com/abc-defg-hij'])(
    'recusa link sem HTTP/HTTPS válido: %s @spec:AC-300',
    async (videoUrl) => {
      const erros = await validate(evento(videoUrl));

      expect(erros).toEqual([
        expect.objectContaining({ property: 'video_url' }),
      ]);
    },
  );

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
});
