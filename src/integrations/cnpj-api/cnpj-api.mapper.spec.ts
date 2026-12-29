import { describe, expect, it } from 'vitest';
import {
  hasHeavyMultiCityCnaeCombination,
  hasHeavySpCombination,
  mapCnpjApiRecordToCandidate,
  mapCnpjApiRecordToCnpjData,
} from './cnpj-api.mapper.js';
import type { CnpjApiRecord } from './cnpj-api.types.js';

const SAMPLE_RECORD: CnpjApiRecord = {
  cnpj_raiz: '00000000',
  razao_social: 'SOLAR EXEMPLO LTDA',
  capital_social: '150000.50',
  natureza_juridica: { id: '2062', descricao: 'Sociedade Empresária Limitada' },
  porte: { id: '01', descricao: 'Micro Empresa' },
  simples: { simples: 'Sim', mei: 'Não' },
  estabelecimento: {
    cnpj: '12345678000199',
    nome_fantasia: 'SOLAR EXEMPLO',
    situacao_cadastral: 'Ativa',
    data_inicio_atividade: '2021-05-10',
    logradouro: 'AV PAULISTA',
    numero: '1000',
    complemento: 'SALA 12',
    bairro: 'BELA VISTA',
    cep: '01310100',
    ddd1: '11',
    telefone1: '30001234',
    ddd2: '11',
    telefone2: '988887777',
    email: 'CONTATO@SOLAR.TEST',
    estado: { sigla: 'SP', nome: 'São Paulo' },
    cidade: { id: 7107, nome: 'SAO PAULO' },
    atividade_principal: {
      id: '4321500',
      descricao: 'Instalação e manutenção elétrica',
    },
  },
  socios: [
    {
      nome: 'MARIA SILVA',
      faixa_etaria: '31 a 40 anos',
      data_entrada: '2021-05-10',
      qualificacao_socio: { id: 49, descricao: 'Sócio-Administrador' },
    },
  ],
};

describe('cnpj-api.mapper', () => {
  it('mapeia registro completo para CnpjCaptureCandidate', () => {
    const candidate = mapCnpjApiRecordToCandidate(SAMPLE_RECORD, {
      alreadyInPool: true,
      cached304: true,
    });

    expect(candidate.cnpj).toBe('12345678000199');
    expect(candidate.companyName).toBe('SOLAR EXEMPLO LTDA');
    expect(candidate.tradeName).toBe('SOLAR EXEMPLO');
    expect(candidate.capitalSocial).toBe(150000.5);
    expect(candidate.companySize).toBe('ME');
    expect(candidate.phone1).toBe('1130001234');
    expect(candidate.phone2).toBe('11988887777');
    expect(candidate.email).toBe('contato@solar.test');
    expect(candidate.simplesOptante).toBe(true);
    expect(candidate.meiOptante).toBe(false);
    expect(candidate.socios).toEqual([
      {
        name: 'MARIA SILVA',
        role: 'Sócio-Administrador',
        ageRange: '31 a 40 anos',
        entryDate: '2021-05-10',
      },
    ]);
    expect(candidate.alreadyInPool).toBe(true);
    expect(candidate.cached304).toBe(true);
  });

  it('mapeia registro para CnpjData compatível com BrasilApiService', () => {
    const data = mapCnpjApiRecordToCnpjData(SAMPLE_RECORD);
    expect(data.cnpj).toBe('12345678000199');
    expect(data.razao_social).toBe('SOLAR EXEMPLO LTDA');
    expect(data.cnae_fiscal).toBe('4321500');
    expect(data.ddd_telefone_1).toBe('1130001234');
    expect(data.uf).toBe('SP');
    expect(data.qsa).toEqual([
      {
        nome_socio: 'MARIA SILVA',
        qualificacao_socio: 'Sócio-Administrador',
        cnpj_cpf_do_socio: null,
      },
    ]);
  });

  it('detecta combinações pesadas em estado_id=SP', () => {
    expect(
      hasHeavySpCombination({ estado_id: 'SP', atividade_id: '4321500' }),
    ).toBe(true);
    expect(
      hasHeavySpCombination({ estado_id: 'sp', razao_social: 'SOLAR' }),
    ).toBe(true);
    expect(
      hasHeavySpCombination({
        estado_id: 'SP',
        situacao_cadastral: '02',
        data_inicio_atividade_de: '2020-01-01',
      }),
    ).toBe(false);
    expect(
      hasHeavySpCombination({ estado_id: 'MG', atividade_id: '4321500' }),
    ).toBe(false);
  });

  it('detecta combinação pesada de múltiplas cidades com CNAE', () => {
    expect(
      hasHeavyMultiCityCnaeCombination({
        cidade_id: '7107,6001',
        atividade_principal_id: '6203100',
      }),
    ).toBe(true);
    expect(
      hasHeavyMultiCityCnaeCombination({
        cidade_id: '7107',
        atividade_principal_id: '6203100',
      }),
    ).toBe(false);
    expect(
      hasHeavyMultiCityCnaeCombination({
        cidade_id: '7107,6001',
        situacao_cadastral: '02',
      }),
    ).toBe(false);
  });
});
