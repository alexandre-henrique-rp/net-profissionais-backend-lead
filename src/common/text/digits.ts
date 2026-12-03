/**
 * Documentos, CEP e telefone são guardados **só com dígitos**: a máscara
 * (`.`, `-`, `/`, parênteses, espaços) é problema da tela, nunca do banco.
 */
export function onlyDigits(value: string): string {
  return value.replace(/\D/g, '');
}

/** Dígitos de um valor opcional; vazio ou ausente vira `null`. */
export function digitsOrNull(value?: string | null): string | null {
  const digits = onlyDigits(value ?? '');

  return digits.length > 0 ? digits : null;
}

/** Para `@Transform` de DTO: tira a máscara de strings e deixa o resto passar. */
export function stripNonDigits(value: unknown): unknown {
  return typeof value === 'string' ? onlyDigits(value) : value;
}
