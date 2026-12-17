import {
  isWonDeal,
  isWonStage,
  WON_STAGE_CODE,
  wonDealConditions,
  wonDealWhere,
  wonStageWhere,
} from './won-stage.js';

const WON_AT = new Date('2026-10-12T15:00:00.000Z');

describe('regra de negócio ganho do Financeiro', () => {
  it('reconhece a etapa canônica de ganho', () => {
    expect(WON_STAGE_CODE).toBe('6_fechado_ganho');
    expect(isWonStage({ code: '6_fechado_ganho', isLostStage: false })).toBe(
      true,
    );
    expect(
      isWonStage({
        code: '6_fechado_ganho',
        isLostStage: false,
        ownerId: null,
      }),
    ).toBe(true);
    expect(isWonStage({ code: '5_negociacao', isLostStage: false })).toBe(
      false,
    );
  });

  it('reconhece a coluna pessoal ancorada no ganho e ignora o código dela', () => {
    expect(
      isWonStage({
        code: 'u1_fechados',
        isLostStage: false,
        ownerId: 'u1',
        canonicalCode: '6_fechado_ganho',
      }),
    ).toBe(true);
    // Sem âncora, "ganho" no código não basta (ASM-184).
    expect(
      isWonStage({
        code: 'u1_ganho',
        isLostStage: false,
        ownerId: 'u1',
        canonicalCode: null,
      }),
    ).toBe(false);
    // Coluna pessoal com o código canônico, mas sem âncora, também não.
    expect(
      isWonStage({
        code: '6_fechado_ganho',
        isLostStage: false,
        ownerId: 'u1',
        canonicalCode: null,
      }),
    ).toBe(false);
  });

  it('não trata etapa de perda como ganho', () => {
    expect(isWonStage({ code: '6_fechado_ganho', isLostStage: true })).toBe(
      false,
    );
  });

  it('exige a data do ganho e fora da perda para ser negócio ganho', () => {
    const stage = { code: '6_fechado_ganho', isLostStage: false };

    expect(isWonDeal({ wonAt: WON_AT, status: 'CLAIMED', stage })).toBe(true);
    expect(isWonDeal({ wonAt: null, status: 'CLAIMED', stage })).toBe(false);
    expect(isWonDeal({ wonAt: undefined, stage })).toBe(false);
    expect(isWonDeal({ wonAt: WON_AT, status: 'LOST', stage })).toBe(false);
    expect(
      isWonDeal({
        wonAt: WON_AT,
        status: 'CLAIMED',
        stage: { code: '5_negociacao', isLostStage: false },
      }),
    ).toBe(false);
  });

  it('monta o where Prisma da etapa e do negócio ganho', () => {
    const stage = {
      isLostStage: false,
      OR: [
        { ownerId: null, code: '6_fechado_ganho' },
        { ownerId: { not: null }, canonicalCode: '6_fechado_ganho' },
      ],
    };

    expect(wonStageWhere()).toEqual(stage);
    expect(wonDealConditions()).toEqual({
      wonAt: { not: null },
      status: { not: 'LOST' },
      stage,
    });
    expect(wonDealWhere('tenant-1')).toEqual({
      tenantId: 'tenant-1',
      wonAt: { not: null },
      status: { not: 'LOST' },
      stage,
    });
  });
});
