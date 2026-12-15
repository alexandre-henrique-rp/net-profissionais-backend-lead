import { escapeLikeTerm } from './ilike.js';

describe('escapeLikeTerm', () => {
  it('escapa os curingas do LIKE para o termo ser literal @spec:AC-414', () => {
    expect(escapeLikeTerm('100%_admin')).toBe('100\\%\\_admin');
    expect(escapeLikeTerm('50%')).toBe('50\\%');
    expect(escapeLikeTerm('a_b')).toBe('a\\_b');
  });

  it('escapa a própria barra para não desfazer o escape @spec:AC-414', () => {
    expect(escapeLikeTerm('a\\b')).toBe('a\\\\b');
    expect(escapeLikeTerm('\\%')).toBe('\\\\\\%');
  });

  it('não mexe em texto sem curinga @spec:AC-414', () => {
    expect(escapeLikeTerm('solar.*')).toBe('solar.*');
    expect(escapeLikeTerm('a+b(c)')).toBe('a+b(c)');
    expect(escapeLikeTerm('')).toBe('');
  });
});
