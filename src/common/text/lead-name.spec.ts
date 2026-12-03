import { describe, expect, it } from 'vitest';
import { leadDisplayName } from './lead-name.js';

describe('nome de exibição do lead (Dashboard)', () => {
  it('PJ mostra a fantasia e, sem ela, a razão social @spec:AC-310', () => {
    expect(
      leadDisplayName({
        personType: 'PJ',
        companyName: 'Solar Tech Engenharia LTDA',
        tradeName: 'Solar Tech',
        contacts: [{ name: 'Ana' }],
      }),
    ).toBe('Solar Tech');
    expect(
      leadDisplayName({
        personType: 'PJ',
        companyName: 'Solar Tech Engenharia LTDA',
        tradeName: '  ',
      }),
    ).toBe('Solar Tech Engenharia LTDA');
  });

  it('PF (CPF) mostra o nome do contato @spec:AC-309', () => {
    expect(
      leadDisplayName({
        personType: 'PF',
        companyName: null,
        tradeName: null,
        contacts: [{ name: 'Maria da Silva' }],
      }),
    ).toBe('Maria da Silva');
  });

  it('sem nenhum nome devolve null', () => {
    expect(
      leadDisplayName({ personType: 'PF', companyName: null, tradeName: null }),
    ).toBeNull();
  });
});
