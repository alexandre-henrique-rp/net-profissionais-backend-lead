import { describe, expect, it } from 'vitest';
import { parseVoiceCommand } from './voice-parser.js';

// Terça-feira, 29/12/2026 às 10:00 no horário de Brasília (13:00 UTC)
const AGORA = new Date('2026-12-29T13:00:00.000Z');

describe('parseVoiceCommand', () => {
  it('interpreta um agendamento completo com data relativa, hora, duração e tipo', () => {
    const parsed = parseVoiceCommand(
      'Agendar reunião com Solar Villa amanhã às 15h30 por 1 hora',
      { now: AGORA },
    );

    expect(parsed.intent).toBe('agenda');
    expect(parsed.title).toBe('Reunião com Solar Villa');
    expect(parsed.duration_minutes).toBe(60);
    expect(parsed.agenda_kind).toBe('EVENTO');
    expect(parsed.agenda_priority).toBe('NORMAL');
    expect(parsed.agenda_scope).toBe('GENERAL');
    expect(parsed.starts_at).toBe('2026-12-30T18:30:00.000Z');
    expect(parsed.ends_at).toBe('2026-12-30T19:30:00.000Z');
    expect(parsed.confidence).toBe('high');
    expect(parsed.warnings).toEqual([]);
  });

  it('identifica tipo CONTATO, prioridade URGENTE e agenda pessoal', () => {
    const parsed = parseVoiceCommand(
      'Ligar para Carlos hoje às 14:00 urgente na minha agenda pessoal',
      { now: AGORA },
    );

    expect(parsed.intent).toBe('agenda');
    expect(parsed.agenda_kind).toBe('CONTATO');
    expect(parsed.agenda_priority).toBe('URGENTE');
    expect(parsed.agenda_scope).toBe('PERSONAL');
    expect(parsed.starts_at).toBe('2026-12-29T17:00:00.000Z');
    expect(parsed.ends_at).toBe('2026-12-29T17:30:00.000Z');
    expect(parsed.title).toContain('Carlos');
  });

  it('interpreta uma tarefa com prazo e prioridade alta', () => {
    const parsed = parseVoiceCommand(
      'Criar tarefa enviar proposta revisada amanhã prioridade alta',
      { now: AGORA },
    );

    expect(parsed.intent).toBe('task');
    expect(parsed.title).toBe('Enviar proposta revisada');
    expect(parsed.task_priority).toBe('ALTA');
    expect(parsed.due_at).toBe('2026-12-30T21:00:00.000Z');
    expect(parsed.starts_at).toBeNull();
  });

  it('respeita o modo forçado pelo usuário (task/agenda)', () => {
    const comoTarefa = parseVoiceCommand('Reunião de alinhamento sexta às 10h', {
      mode: 'task',
      now: AGORA,
    });
    expect(comoTarefa.intent).toBe('task');
    // Terça 29/12 -> sexta é 01/01/2027 às 10:00 BRT (13:00 UTC)
    expect(comoTarefa.due_at).toBe('2027-01-01T13:00:00.000Z');

    const comoAgenda = parseVoiceCommand('Enviar contrato', {
      mode: 'agenda',
      now: AGORA,
    });
    expect(comoAgenda.intent).toBe('agenda');
    // 10:00 BRT + 30 min = 10:30 BRT (13:30 UTC)
    expect(comoAgenda.starts_at).toBe('2026-12-29T13:30:00.000Z');
    expect(comoAgenda.warnings.length).toBeGreaterThan(0);
  });

  it('usa o horário mais próximo do atual quando há data explícita sem horário', () => {
    const parsed = parseVoiceCommand('Agendar reunião amanhã', {
      now: AGORA,
    });

    expect(parsed.intent).toBe('agenda');
    // Amanhã (30/12) às 10:30 BRT (13:30 UTC), não 09:00
    expect(parsed.starts_at).toBe('2026-12-30T13:30:00.000Z');
    expect(parsed.ends_at).toBe('2026-12-30T14:00:00.000Z');
    expect(parsed.warnings).toContain('Horário não informado — usamos 10:30.');
  });

  it('entende data explícita DD/MM e período da tarde', () => {
    const parsed = parseVoiceCommand(
      'Marcar suporte técnico dia 05/01 às 3 da tarde',
      { now: AGORA },
    );

    expect(parsed.intent).toBe('agenda');
    expect(parsed.agenda_kind).toBe('SUPORTE');
    expect(parsed.starts_at).toBe('2027-01-05T18:00:00.000Z');
  });

  it('entende "depois de amanhã", "meio-dia" e "por meia hora"', () => {
    const parsed = parseVoiceCommand(
      'Lembrete conferir pagamento depois de amanhã ao meio-dia por meia hora',
      { now: AGORA },
    );

    expect(parsed.intent).toBe('agenda');
    expect(parsed.agenda_kind).toBe('LEMBRETE');
    expect(parsed.duration_minutes).toBe(30);
    expect(parsed.starts_at).toBe('2026-12-31T15:00:00.000Z');
    expect(parsed.ends_at).toBe('2026-12-31T15:30:00.000Z');
  });
});
