import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../common/auth/auth.types.js';
import { VoiceController } from './voice.controller.js';
import type { VoiceService } from './voice.service.js';

const USER: AuthUser = {
  userId: '11111111-1111-4111-8111-111111111111',
  tenantId: 'tenant-1',
  email: 'vendedor@np.test',
  name: 'Vendedor',
  role: 'USER',
  operationalRole: 'VENDEDOR',
  sessionId: 'sess-1',
};

function makeController() {
  const voice = {
    getAssistantTokenStatus: vi.fn(),
    generateAssistantToken: vi.fn(),
    revokeAssistantToken: vi.fn(),
    parse: vi.fn(),
    execute: vi.fn(),
  };

  return {
    controller: new VoiceController(voice as unknown as VoiceService),
    voice,
  };
}

describe('VoiceController', () => {
  it('executePlain devolve apenas a mensagem em texto puro para agendamento', async () => {
    const { controller, voice } = makeController();
    voice.execute.mockResolvedValue({
      intent: 'agenda',
      message: 'Agendamento "Reunião Solar Villa" criado com sucesso.',
    });

    const response = await controller.executePlain(USER, {
      transcript: 'Agendar reunião Solar Villa amanhã às 15h',
    });

    expect(voice.execute).toHaveBeenCalledWith(USER, {
      transcript: 'Agendar reunião Solar Villa amanhã às 15h',
    });
    expect(response).toBe(
      'Agendamento "Reunião Solar Villa" criado com sucesso.',
    );
  });

  it('executePlain devolve apenas a mensagem em texto puro para tarefa', async () => {
    const { controller, voice } = makeController();
    voice.execute.mockResolvedValue({
      intent: 'task',
      message: 'Tarefa "Enviar proposta" criada em "Comercial".',
    });

    const response = await controller.executePlain(USER, {
      transcript: 'Criar tarefa enviar proposta',
    });

    expect(response).toBe('Tarefa "Enviar proposta" criada em "Comercial".');
  });

  it('delega execute, parse e gerenciamento de token ao VoiceService', async () => {
    const { controller, voice } = makeController();
    voice.getAssistantTokenStatus.mockResolvedValue({
      connected: true,
      created_at: '2026-12-31T10:00:00.000Z',
      expires_at: '2027-12-31T10:00:00.000Z',
    });
    voice.generateAssistantToken.mockResolvedValue({
      token: 'tok-123',
      token_type: 'Bearer',
    });
    voice.revokeAssistantToken.mockResolvedValue({ revoked: true });
    voice.parse.mockReturnValue({ intent: 'task', title: 'Teste' });
    voice.execute.mockResolvedValue({
      intent: 'task',
      message: 'Tarefa "Teste" criada em "Comercial".',
    });

    expect(await controller.getAssistantToken(USER)).toMatchObject({
      connected: true,
    });
    expect(await controller.generateAssistantToken(USER)).toMatchObject({
      token: 'tok-123',
    });
    expect(await controller.revokeAssistantToken(USER)).toEqual({
      revoked: true,
    });
    expect(controller.parse({ transcript: 'Teste' })).toEqual({
      intent: 'task',
      title: 'Teste',
    });
    expect(
      await controller.execute(USER, { transcript: 'Teste' }),
    ).toMatchObject({
      intent: 'task',
    });
  });
});
