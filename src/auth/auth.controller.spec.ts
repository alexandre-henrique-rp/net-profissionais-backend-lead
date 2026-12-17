import type { Request, Response } from 'express';
import { SESSION_COOKIE_NAME } from '../common/auth/session.service.js';
import { REDIS_TTL } from '../redis/redis.service.js';
import { AuthController } from './auth.controller.js';
import type { AuthService } from './auth.service.js';

describe('AuthController', () => {
  it('grava o cookie np_session com maxAge de 15 dias no login', async () => {
    const publicUser = {
      id: 'user-1',
      name: 'Carlos Admin',
      email: 'carlos@netprofissional.com.br',
      role: 'ADMIN' as const,
      operationalRole: 'ADMIN' as const,
      status: 'ACTIVE' as const,
    };

    const loginMock = vi.fn(async () => ({
      sessionId: 'sess-123',
      user: publicUser,
      token: 'jwt-token',
    }));

    const controller = new AuthController({
      login: loginMock,
    } as unknown as AuthService);

    const cookieMock = vi.fn();
    const request = { ip: '127.0.0.1' } as Request;
    const response = { cookie: cookieMock } as unknown as Response;

    const resultado = await controller.login(
      { email: 'carlos@netprofissional.com.br', password: 'secret' },
      request,
      response,
    );

    expect(cookieMock).toHaveBeenCalledWith(SESSION_COOKIE_NAME, 'sess-123', {
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/',
      maxAge: 15 * 24 * 60 * 60 * 1000,
    });
    expect(REDIS_TTL.session * 1000).toBe(15 * 24 * 60 * 60 * 1000);
    expect(resultado).toEqual({ user: publicUser, token: 'jwt-token' });
  });
});
