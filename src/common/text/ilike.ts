/**
 * Escapa os curingas do `LIKE`/`ILIKE`.
 *
 * O Prisma passa a busca como parâmetro do `ILIKE`: sem escapar, um `%` ou um
 * `_` digitado pela pessoa vira curinga — a consulta deixa de filtrar e pode
 * devolver o que não deveria. O `\` entra na lista para o escape não ser
 * desfeito por um termo que já o traga.
 */
export function escapeLikeTerm(term: string): string {
  return term.replace(/[\\%_]/g, (match) => `\\${match}`);
}
