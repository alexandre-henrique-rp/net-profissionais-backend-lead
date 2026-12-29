import { StreamableFile } from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { UserAvatarController } from './user-avatar.controller.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const COLEGA_ID = '33333333-3333-4333-8333-333333333333';

const vendedor: AuthUser = {
  userId: USER_ID,
  tenantId: TENANT_ID,
  sessionId: 'sess-1',
  role: 'USUARIO',
  operationalRole: 'VENDEDOR',
};

describe('UserAvatarController', () => {
  it('retorna o binário do avatar escopado pelo tenant autenticado', async () => {
    const content = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const findFirst = vi.fn(async () => ({
      mimeType: 'image/png',
      sizeBytes: content.length,
      content,
    }));
    const controller = new UserAvatarController({
      userAvatar: { findFirst },
    } as unknown as PrismaService);

    const file = await controller.getAvatar(COLEGA_ID, vendedor);

    expect(file).toBeInstanceOf(StreamableFile);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        userId: COLEGA_ID,
        user: { tenantId: TENANT_ID },
      },
      select: { mimeType: true, sizeBytes: true, content: true },
    });
  });

  it('retorna 404 para UUID inválido ou avatar inexistente no tenant', async () => {
    const findFirst = vi.fn(async () => null);
    const controller = new UserAvatarController({
      userAvatar: { findFirst },
    } as unknown as PrismaService);

    await expect(
      controller.getAvatar('nao-e-uuid', vendedor),
    ).rejects.toBeInstanceOf(BusinessException);
    expect(findFirst).not.toHaveBeenCalled();

    await expect(
      controller.getAvatar(COLEGA_ID, vendedor),
    ).rejects.toBeInstanceOf(BusinessException);
  });
});
