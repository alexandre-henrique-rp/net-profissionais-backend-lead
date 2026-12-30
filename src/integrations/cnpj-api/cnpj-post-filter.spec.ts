import { describe, expect, it } from 'vitest';
import type { CnpjCaptureCandidate } from './cnpj-api.types.js';
import {
  extractPostFilterCriteria,
  isLandlinePhone,
  isMobilePhone,
  matchesPostFilter,
} from './cnpj-post-filter.js';

function makeCandidate(
  overrides: Partial<CnpjCaptureCandidate> = {},
): CnpjCaptureCandidate {
  return {
    cnpj: '11111111000111',
    companyName: 'EMPRESA EXEMPLO LTDA',
    tradeName: 'EXEMPLO',
    situacaoCadastral: 'Ativa',
    openingDate: '2022-01-10',
    establishmentType: 'MATRIZ',
    primaryCnae: '6203100',
    cnaeDescription: 'Software',
    capitalSocial: 100_000,
    companySize: 'ME',
    companySizeLabel: 'Microempresa',
    naturezaJuridica: 'Sociedade Empresária Limitada',
    sector: 'OUTROS',
    phone1: '1133334444',
    phone2: '11998887777',
    email: 'contato@exemplo.com.br',
    postalCode: '01001000',
    street: 'PRACA DA SE',
    number: '1',
    complement: null,
    neighborhood: 'SÉ CENTRO',
    city: 'SAO PAULO',
    state: 'SP',
    simplesOptante: true,
    meiOptante: false,
    socios: [],
    alreadyInPool: false,
    cached304: false,
    ...overrides,
  };
}

describe('cnpj-post-filter', () => {
  it('classifica corretamente telefone fixo e celular brasileiro', () => {
    expect(isLandlinePhone('1133334444')).toBe(true);
    expect(isLandlinePhone('11998887777')).toBe(false);
    expect(isMobilePhone('11998887777')).toBe(true);
    expect(isMobilePhone('1188776655')).toBe(true);
    expect(isMobilePhone('1133334444')).toBe(false);
  });

  it('valida conflitos mutuamente exclusivos e capital invertido', () => {
    expect(() =>
      extractPostFilterCriteria({ somente_mei: true, excluir_mei: true }),
    ).toThrow(/Somente MEI/i);
    expect(() =>
      extractPostFilterCriteria({
        somente_simples: true,
        excluir_simples: true,
      }),
    ).toThrow(/Simples Nacional/i);
    expect(() =>
      extractPostFilterCriteria({ somente_matriz: true, somente_filial: true }),
    ).toThrow(/matriz/i);
    expect(() =>
      extractPostFilterCriteria({ somente_fixo: true, somente_celular: true }),
    ).toThrow(/fixo/i);
    expect(() =>
      extractPostFilterCriteria({
        capital_social_min: 500_000,
        capital_social_max: 100_000,
      }),
    ).toThrow(/mínimo/i);
  });

  it('filtra bairro (sem acento), DDD, capital social, MEI/Simples, matriz/filial e contatos', () => {
    const candidate = makeCandidate();

    const { criteria, activeLabels } = extractPostFilterCriteria({
      bairro: 'se centro',
      ddd: '11',
      capital_social_min: 50_000,
      capital_social_max: 200_000,
      excluir_mei: true,
      somente_simples: true,
      somente_matriz: true,
      com_telefone: true,
      somente_fixo: true,
      com_email: true,
    });

    expect(activeLabels.length).toBe(9);
    expect(matchesPostFilter(candidate, criteria)).toBe(true);

    // Falha em bairro
    expect(
      matchesPostFilter(makeCandidate({ neighborhood: 'PINHEIROS' }), criteria),
    ).toBe(false);
    // Falha em DDD
    expect(
      matchesPostFilter(
        makeCandidate({ phone1: '3133334444', phone2: null }),
        criteria,
      ),
    ).toBe(false);
    // Falha em capital social
    expect(
      matchesPostFilter(makeCandidate({ capitalSocial: 10_000 }), criteria),
    ).toBe(false);
    // Falha em excluir MEI
    expect(
      matchesPostFilter(makeCandidate({ meiOptante: true }), criteria),
    ).toBe(false);
    // Falha em somente Simples
    expect(
      matchesPostFilter(makeCandidate({ simplesOptante: false }), criteria),
    ).toBe(false);
    // Falha em somente matriz
    expect(
      matchesPostFilter(makeCandidate({ establishmentType: 'FILIAL' }), criteria),
    ).toBe(false);
    // Falha em somente fixo
    expect(
      matchesPostFilter(
        makeCandidate({ phone1: '11998887777', phone2: null }),
        criteria,
      ),
    ).toBe(false);
    // Falha em com e-mail
    expect(matchesPostFilter(makeCandidate({ email: null }), criteria)).toBe(
      false,
    );
  });

  it('filtra somente celular e somente MEI', () => {
    const { criteria } = extractPostFilterCriteria({
      somente_mei: true,
      somente_celular: true,
    });

    expect(
      matchesPostFilter(
        makeCandidate({
          meiOptante: true,
          phone1: '11988887777',
          phone2: null,
        }),
        criteria,
      ),
    ).toBe(true);
    expect(
      matchesPostFilter(
        makeCandidate({
          meiOptante: true,
          phone1: '1133334444',
          phone2: null,
        }),
        criteria,
      ),
    ).toBe(false);
  });
});
