/**
 * Validação dos ids que chegam por rota ou query string.
 *
 * As colunas do banco são `uuid`: um id malformado faria o Prisma estourar um
 * erro de validação (500) em vez de responder "não encontrado". Aqui o id
 * malformado vira 404, que é o que a tela sabe tratar.
 */
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | undefined): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}
