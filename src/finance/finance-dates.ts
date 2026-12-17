import { resolvePeriod } from '../dashboard/period.js';

/**
 * Datas do perfil Financeiro (ADR-011).
 *
 * "Hoje", o mês da comissão e o filtro `month` seguem o fuso do produto
 * (America/Sao_Paulo, offset fixo -03:00 — o mesmo de `tasks/task-import`).
 * As colunas `@db.Date` (emissão, vencimento, pagamento e mês) entram e saem
 * como `AAAA-MM-DD`, gravadas à meia-noite UTC para o dia não escorregar.
 */

/** Fuso do produto. */
export const FINANCE_TIME_ZONE = 'America/Sao_Paulo';

/** Offset fixo do fuso do produto (o Brasil não tem horário de verão). */
const SAO_PAULO_OFFSET = '-03:00';

/** `AAAA-MM` com mês de 01 a 12. */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** `AAAA-MM-DD` (o calendário é conferido à parte, em `parseDateOnly`). */
export const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const SAO_PAULO_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: FINANCE_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Dia do instante no fuso do produto, em `AAAA-MM-DD`. */
export function dayInSaoPaulo(date: Date): string {
  return SAO_PAULO_DAY.format(date);
}

/** Hoje no fuso do produto (`AAAA-MM-DD`), igual ao `todayISO` do frontend. */
export function todayInSaoPaulo(now: Date = new Date()): string {
  return dayInSaoPaulo(now);
}

/** Mês do instante no fuso do produto (`AAAA-MM`): o mês da comissão. */
export function monthOfInstant(date: Date): string {
  return dayInSaoPaulo(date).slice(0, 7);
}

/** O texto é um mês `AAAA-MM` válido? */
export function isValidMonth(value: unknown): value is string {
  return typeof value === 'string' && MONTH_PATTERN.test(value);
}

/** `2026-12` + 1 → `2027-01`. */
export function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));

  return date.toISOString().slice(0, 7);
}

/**
 * Janela do mês no fuso do produto: `from` inclusivo, `toExclusive` exclusivo
 * (primeiro instante do mês seguinte). É o recorte de `wonAt`.
 */
export function monthRange(month: string): { from: Date; toExclusive: Date } {
  return {
    from: new Date(`${month}-01T00:00:00${SAO_PAULO_OFFSET}`),
    toExclusive: new Date(
      `${shiftMonth(month, 1)}-01T00:00:00${SAO_PAULO_OFFSET}`,
    ),
  };
}

/** `AAAA-MM` → valor da coluna `@db.Date` do mês (`AAAA-MM-01`). */
export function monthToDate(month: string): Date {
  return new Date(`${month}-01T00:00:00.000Z`);
}

/**
 * `AAAA-MM-DD` → valor da coluna `@db.Date`; formato ou calendário inválido
 * (`2026-02-30`) → `null`. O round-trip pega o dia que o `Date` normalizaria.
 */
export function parseDateOnly(value: string | null | undefined): Date | null {
  if (typeof value !== 'string' || !DATE_ONLY_PATTERN.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return null;
  }

  return date;
}

/** Valor da coluna `@db.Date` → `AAAA-MM-DD`. */
export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** `AAAA-MM-DD` (ou a coluna `@db.Date`) → `dd/mm/aaaa`. */
export function formatDateOnlyBR(value: Date | string): string {
  const iso = typeof value === 'string' ? value : toDateOnly(value);

  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** Instante → `dd/mm/aaaa` no fuso do produto (data do ganho no CSV/PDF). */
export function formatInstantBR(date: Date): string {
  return formatDateOnlyBR(dayInSaoPaulo(date));
}

/**
 * Data local do servidor (`AAAA-MM-DD`). É o dia das bordas do `ResolvedPeriod`
 * do dashboard, que é resolvido no fuso do servidor.
 */
export function localDayISO(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${date.getFullYear()}-${month}-${day}`;
}

/** Período do painel financeiro: dias e instantes no fuso do produto. */
export interface FinancePeriod {
  /** Primeiro instante do primeiro dia (00:00 em São Paulo). */
  from: Date;
  /** Último instante do último dia (23:59:59.999 em São Paulo). */
  to: Date;
  fromDay: string;
  toDay: string;
  label: string;
}

/**
 * Resolve o período de `GET /dashboard/finance` em America/Sao_Paulo, para os
 * KPIs da coorte usarem o mesmo mês que a meta e as comissões (`monthRange`),
 * qualquer que seja o fuso do servidor (o container roda em UTC).
 *
 * As regras do período (opções rápidas, validação do personalizado e rótulos)
 * são as de `resolvePeriod`: ele recebe um "agora" cujo dia local é o dia de
 * hoje em São Paulo, e os dias resolvidos viram instantes com o offset -03:00.
 */
export function resolveFinancePeriod(
  period: string | null | undefined,
  startDate: string | null | undefined,
  endDate: string | null | undefined,
  now: Date = new Date(),
): FinancePeriod {
  const [year, month, day] = todayInSaoPaulo(now).split('-').map(Number);
  // Meio-dia local: o dia não escorrega em nenhum fuso do servidor.
  const localNow = new Date(year, month - 1, day, 12, 0, 0, 0);
  const resolved = resolvePeriod(period, startDate, endDate, localNow);
  const fromDay = localDayISO(resolved.from);
  const toDay = localDayISO(resolved.to);

  return {
    from: new Date(`${fromDay}T00:00:00.000${SAO_PAULO_OFFSET}`),
    to: new Date(`${toDay}T23:59:59.999${SAO_PAULO_OFFSET}`),
    fromDay,
    toDay,
    label: resolved.label,
  };
}
