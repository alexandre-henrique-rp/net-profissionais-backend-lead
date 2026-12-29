import {
  Controller,
  Get,
  Header,
  Param,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Entrega a foto de perfil de qualquer colaborador do mesmo tenant.
 *
 * Fica fora de `UsersController` (que exige `ADMIN`) porque qualquer usuário
 * autenticado precisa renderizar o avatar dos colegas na agenda, nas tarefas e
 * nos comentários.
 */
@ApiTags('users')
@ApiCookieAuth('np_session')
@Controller('users')
export class UserAvatarController {
  constructor(private readonly prisma: PrismaService) {}

  @Get(':id/avatar')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, max-age=86400')
  @ApiProduces('image/png', 'image/jpeg', 'image/webp')
  @ApiOperation({ summary: 'Retorna a foto de perfil de um colaborador do tenant' })
  @ApiResponse({ status: 200, description: 'Imagem do avatar.' })
  @ApiResponse({ status: 404, description: 'Avatar não encontrado.' })
  async getAvatar(
    @Param('id') userId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<StreamableFile> {
    if (!UUID_PATTERN.test(userId)) {
      throw new BusinessException(
        404,
        'AVATAR_NOT_FOUND',
        'Foto de perfil não encontrada.',
      );
    }

    const avatar = await this.prisma.userAvatar.findFirst({
      where: {
        userId,
        user: { tenantId: user.tenantId },
      },
      select: {
        mimeType: true,
        sizeBytes: true,
        content: true,
      },
    });

    if (!avatar) {
      throw new BusinessException(
        404,
        'AVATAR_NOT_FOUND',
        'Foto de perfil não encontrada.',
      );
    }

    return new StreamableFile(Buffer.from(avatar.content), {
      type: avatar.mimeType,
      length: avatar.sizeBytes,
    });
  }
}
