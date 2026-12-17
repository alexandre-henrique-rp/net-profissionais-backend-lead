import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';

/**
 * Rotas do perfil Financeiro (ADR-011).
 *
 * Reproduz o erro reportado: `GET /api/v1/finance/deals?status=A_FATURAR…`
 * respondia **404** porque o módulo não existia. Sem sessão, a rota que existe
 * responde 401 (o guard roda antes do controller); 404 quer dizer que ela não
 * foi registrada.
 */
describe('Rotas do Financeiro (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('sem sessão as rotas do Financeiro respondem 401, nunca 404, e estão no Swagger @spec:AC-470', async () => {
    const caminhos = [
      '/api/v1/finance/deals?status=A_FATURAR&page=1&per_page=1',
      '/api/v1/dashboard/finance',
      '/api/v1/finance/commissions?month=2026-10',
    ];

    for (const caminho of caminhos) {
      const response = await request(app.getHttpServer()).get(caminho);

      expect(response.status, caminho).toBe(401);
      expect(response.body.success, caminho).toBe(false);
      expect(response.body.error.code, caminho).toBe('UNAUTHORIZED');
    }

    const docs = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);
    const paths = Object.keys(docs.body.paths);

    expect(paths).toEqual(
      expect.arrayContaining([
        '/api/v1/finance/deals',
        '/api/v1/finance/deals/{tenantLeadId}/invoices',
        '/api/v1/finance/commissions',
        '/api/v1/dashboard/finance',
      ]),
    );
  });
});
