import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../common/auth/roles.decorator.js';
import { UsersController } from './users.controller.js';

/**
 * Guarda de acesso da gestão de colaboradores.
 *
 * A exclusão definitiva é a ação mais destrutiva do produto (apaga o
 * registro, não só suspende o acesso), então a prova de que **só o
 * Administrador** chega nela é o metadado de papel que o `RolesGuard` lê.
 */
describe('UsersController — acesso por papel', () => {
  it('exige ADMIN em todas as rotas de gestão de colaboradores @spec:AC-251', () => {
    // Mesma leitura que o `RolesGuard` faz em tempo de requisição.
    const reflector = new Reflector();
    const rotas = [
      UsersController.prototype.remove,
      UsersController.prototype.block,
      UsersController.prototype.update,
      UsersController.prototype.invite,
      UsersController.prototype.list,
    ];

    for (const rota of rotas) {
      const papeis = reflector.getAllAndOverride<string[]>(ROLES_KEY, [
        rota,
        UsersController,
      ]);

      expect(papeis).toEqual(['ADMIN']);
    }
  });
});
