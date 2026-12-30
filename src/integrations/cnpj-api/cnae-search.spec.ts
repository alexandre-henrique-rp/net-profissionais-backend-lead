import { describe, expect, it } from 'vitest';
import { searchCnaesSemantically } from './cnae-search.js';
import type { CnpjApiCnaeItem } from './cnpj-api.types.js';

const CATALOG: readonly CnpjApiCnaeItem[] = [
  {
    codigo: '6201501',
    descricao: 'Desenvolvimento de programas de computador sob encomenda',
  },
  {
    codigo: '6203100',
    descricao:
      'Desenvolvimento e licenciamento de programas de computador não-customizáveis',
  },
  {
    codigo: '6204000',
    descricao: 'Consultoria em tecnologia da informação',
  },
  {
    codigo: '6311900',
    descricao:
      'Tratamento de dados, provedores de serviços de aplicação e serviços de hospedagem na internet',
  },
  {
    codigo: '9511800',
    descricao:
      'Reparação e manutenção de computadores e de equipamentos periféricos',
  },
  {
    codigo: '2071100',
    descricao: 'Fabricação de tintas, vernizes, esmaltes e lacas',
  },
  {
    codigo: '4781400',
    descricao: 'Comércio varejista de artigos do vestuário e acessórios',
  },
  {
    codigo: '4120400',
    descricao: 'Construção de edifícios',
  },
  {
    codigo: '8630504',
    descricao: 'Atividade odontológica',
  },
];

describe('searchCnaesSemantically', () => {
  it('retorna CNAEs de TI para a sigla "ti" sem trazer falsos positivos como tintas ou artigos', () => {
    const results = searchCnaesSemantically(CATALOG, 'ti');
    const codes = results.map((item) => item.codigo);

    expect(codes).toContain('6201501');
    expect(codes).toContain('6203100');
    expect(codes).toContain('6204000');
    expect(codes).toContain('6311900');
    expect(codes).toContain('9511800');
    expect(codes).not.toContain('2071100');
    expect(codes).not.toContain('4781400');
  });

  it('prioriza código exato e prefixo de código', () => {
    expect(searchCnaesSemantically(CATALOG, '6203100')[0]?.codigo).toBe(
      '6203100',
    );
    const prefixCodes = searchCnaesSemantically(CATALOG, '620').map(
      (item) => item.codigo,
    );
    expect(prefixCodes).toEqual(['6201501', '6203100', '6204000']);
  });

  it('encontra termos sem acento e com erro leve de digitação', () => {
    expect(searchCnaesSemantically(CATALOG, 'construcao')[0]?.codigo).toBe(
      '4120400',
    );
    const fuzzy = searchCnaesSemantically(CATALOG, 'dentsta').map(
      (item) => item.codigo,
    );
    expect(fuzzy).toContain('8630504');
    const typo = searchCnaesSemantically(CATALOG, 'softwre').map(
      (item) => item.codigo,
    );
    expect(typo).toContain('6201501');
  });

  it('retorna catálogo ordenado por código e limitado quando query é vazia', () => {
    const results = searchCnaesSemantically(CATALOG, '   ', 3);
    expect(results.map((item) => item.codigo)).toEqual([
      '2071100',
      '4120400',
      '4781400',
    ]);
  });
});
