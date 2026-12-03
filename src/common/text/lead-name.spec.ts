import { describe, expect, it } from 'vitest';
import { leadDisplayName } from './lead-name.js';

describe('nome de exibição do lead (Dashboard)', () => {
  it('PJ mostra a razão social e, sem ela, a fantasia @spec:AC-310', () => {
    expect(
      leadDisplayName({
        personType: 'PJ',
        companyName: 'Solar Tech Engenharia LTDA',
        tradeName: 'Solar Tech',
        contacts: [{ name: 'Ana' }],
      }),
    ).toBe('Solar Tech Engenharia LTDA');
    expect(
      leadDisplayName({
        personType: 'PJ',
        companyName: '  ',
        tradeName: 'Solar Tech',
      }),
    ).toBe('Solar Tech');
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
