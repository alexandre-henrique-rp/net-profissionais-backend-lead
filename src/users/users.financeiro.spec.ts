import 'reflect-metadata';
import {
  type ArgumentMetadata,
  BadRequestException,
  ValidationPipe,
} from '@nestjs/common';
import { validationPipeOptions } from '../common/validation.js';
import { InviteUserDto } from './dto/invite-user.dto.js';
import { ListUsersQueryDto } from './dto/list-users.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';

/** Reproduz o `ValidationPipe` global (`transform` + `whitelist`). */
async function runValidationPipe(
  value: Record<string, unknown>,
  metatype: ArgumentMetadata['metatype'],
  type: ArgumentMetadata['type'] = 'body',
): Promise<unknown> {
  const pipe = new ValidationPipe(validationPipeOptions);
  return pipe.transform(value, { type, metatype });
}

/** Mensagens de validação de uma recusa 400. */
async function validationMessages(
  value: Record<string, unknown>,
  metatype: ArgumentMetadata['metatype'],
  type: ArgumentMetadata['type'] = 'body',
): Promise<string[]> {
  const error = await runValidationPipe(value, metatype, type).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  const response = (error as BadRequestException).getResponse() as {
    message: string[];
  };
  return response.message;
}

const CONVITE = {
  name: 'Ana Vieira',
  email: 'ana.vieira@eletrominas.com.br',
};

describe('usuários com o perfil Financeiro', () => {
  it('aceita FINANCEIRO no convite, na edição e no filtro e recusa papel inexistente @spec:AC-467', async () => {
    await expect(
      runValidationPipe(
        { ...CONVITE, operational_role: 'FINANCEIRO' },
        InviteUserDto,
      ),
    ).resolves.toMatchObject({ operational_role: 'FINANCEIRO' });
    await expect(
      runValidationPipe({ operational_role: 'FINANCEIRO' }, UpdateUserDto),
    ).resolves.toMatchObject({ operational_role: 'FINANCEIRO' });
    await expect(
      runValidationPipe(
        { operational_role: 'FINANCEIRO' },
        ListUsersQueryDto,
        'query',
      ),
    ).resolves.toMatchObject({ operational_role: 'FINANCEIRO' });

    const conviteRecusado = await validationMessages(
      { ...CONVITE, operational_role: 'GERENTE' },
      InviteUserDto,
    );
    expect(conviteRecusado).toContain(
      'O papel operacional deve ser ADMIN, CAPTADOR, VENDEDOR ou FINANCEIRO.',
    );
    await validationMessages({ operational_role: 'GERENTE' }, UpdateUserDto);
    await validationMessages(
      { operational_role: 'GERENTE' },
      ListUsersQueryDto,
      'query',
    );
  });
});
