import {
  formatDateOnlyBR,
  formatInstantBR,
  isValidMonth,
  localDayISO,
  monthOfInstant,
  monthRange,
  monthToDate,
  parseDateOnly,
  shiftMonth,
  toDateOnly,
  todayInSaoPaulo,
} from './finance-dates.js';

describe('datas do Financeiro', () => {
  it('hoje e o mês seguem o fuso de São Paulo, não o UTC', () => {
    // 02:30 UTC do dia 1º ainda é dia 31 em São Paulo (-03:00).
    const instant = new Date('2026-11-01T02:30:00.000Z');

    expect(todayInSaoPaulo(instant)).toBe('2026-10-31');
    expect(monthOfInstant(instant)).toBe('2026-10');
    expect(formatInstantBR(instant)).toBe('31/10/2026');
  });

  it('a janela do mês vai da meia-noite de São Paulo do dia 1º até o mês seguinte', () => {
    const range = monthRange('2026-12');

    expect(range.from.toISOString()).toBe('2026-12-01T03:00:00.000Z');
    expect(range.toExclusive.toISOString()).toBe('2027-01-01T03:00:00.000Z');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });

  it('o mês vira a coluna de data no dia 1º e só aceita AAAA-MM', () => {
    expect(toDateOnly(monthToDate('2026-10'))).toBe('2026-10-01');
    expect(isValidMonth('2026-10')).toBe(true);
    expect(isValidMonth('2026-13')).toBe(false);
    expect(isValidMonth('2026-1')).toBe(false);
    expect(isValidMonth(undefined)).toBe(false);
  });

  it('a data de calendário faz round-trip e a inexistente vira nulo', () => {
    expect(toDateOnly(parseDateOnly('2026-02-28') as Date)).toBe('2026-02-28');
    expect(parseDateOnly('2026-02-30')).toBeNull();
    expect(parseDateOnly('2026-2-3')).toBeNull();
    expect(parseDateOnly(undefined)).toBeNull();
    expect(formatDateOnlyBR('2026-11-05')).toBe('05/11/2026');
  });

  it('o dia local do período sai em AAAA-MM-DD', () => {
    expect(localDayISO(new Date(2026, 9, 1, 0, 0, 0))).toBe('2026-10-01');
    expect(localDayISO(new Date(2026, 9, 31, 23, 59, 59, 999))).toBe(
      '2026-10-31',
    );
  });
});
