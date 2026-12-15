/**
 * Erros de contrato do módulo Tarefas (Módulo 08).
 *
 * O `code` é o que o frontend consome; a frase em português pode mudar sem
 * quebrar nada. `FORBIDDEN` é o mesmo código usado pelo resto da API.
 */
export const TASK_ERROR_CODES = {
  /** Sem acesso ao módulo, sem vínculo com a página, ou rota de Administrador. */
  forbidden: 'FORBIDDEN',
  /** A pessoa não tem acesso ao módulo — não há o que revogar. */
  accessNotFound: 'TASK_ACCESS_NOT_FOUND',
  /** A página não existe nesta corporação. */
  pageNotFound: 'TASK_PAGE_NOT_FOUND',
  /** A pessoa não é membro desta página. */
  memberNotFound: 'TASK_PAGE_MEMBER_NOT_FOUND',
  /** Pessoa inativa, de outra corporação, inexistente ou sem acesso ao módulo. */
  invalidUsers: 'INVALID_USERS',
  /** A coluna não existe nesta página. */
  columnNotFound: 'TASK_COLUMN_NOT_FOUND',
  /** A coluna ainda tem tarefa e nenhum destino foi informado. */
  columnNotEmpty: 'COLUMN_NOT_EMPTY',
  /** A tarefa não existe nesta corporação. */
  taskNotFound: 'TASK_NOT_FOUND',
} as const;
