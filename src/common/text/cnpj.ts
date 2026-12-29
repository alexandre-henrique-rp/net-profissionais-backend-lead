/**
 * Reduz o CNPJ a 14 dígitos, aceitando a máscara que o usuário digita
 * (`33.456.789/0001-02`). Documento com qualquer outra quantidade de dígitos
 * é inválido e devolve `null`.
 */
export function normalizeCnpj(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const digits = value.replace(/\D/g, '');

  return digits.length === 14 ? digits : null;
}
