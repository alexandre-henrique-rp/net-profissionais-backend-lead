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
  /** A subtarefa não existe nesta tarefa. */
  subtaskNotFound: 'TASK_SUBTASK_NOT_FOUND',
  /** A lista de reordenação não bate com as subtarefas atuais. */
  subtaskOrderMismatch: 'TASK_SUBTASK_ORDER_MISMATCH',
  /** A etiqueta não existe nesta página. */
  labelNotFound: 'TASK_LABEL_NOT_FOUND',
  /** Já existe etiqueta com esse nome na página. */
  labelNameInUse: 'TASK_LABEL_NAME_IN_USE',
  /** A pessoa não é participante desta tarefa. */
  participantNotFound: 'TASK_PARTICIPANT_NOT_FOUND',
  /** O comentário não existe nesta tarefa. */
  commentNotFound: 'TASK_COMMENT_NOT_FOUND',
  /** O lembrete não existe nesta tarefa — ou é de outra pessoa. */
  reminderNotFound: 'TASK_REMINDER_NOT_FOUND',
  /** O anexo não existe nesta tarefa. */
  attachmentNotFound: 'TASK_ATTACHMENT_NOT_FOUND',
  /** Nenhum arquivo válido foi enviado no upload. */
  invalidAttachment: 'INVALID_ATTACHMENT',
  /** O arquivo ultrapassa o limite de 10 MB. */
  attachmentTooLarge: 'ATTACHMENT_TOO_LARGE',
  /** A extensão ou MIME do arquivo não é permitida. */
  attachmentTypeNotAllowed: 'ATTACHMENT_TYPE_NOT_ALLOWED',
  /** A tarefa atingiu o limite máximo de arquivos anexados. */
  attachmentLimitReached: 'ATTACHMENT_LIMIT_REACHED',
  /** O CSV enviado não tem as colunas obrigatórias ou não é legível. */
  importInvalidCsv: 'IMPORT_INVALID_CSV',
  /** O CSV ultrapassa o limite de 5 MB ou de linhas por importação. */
  importTooLarge: 'IMPORT_TOO_LARGE',
} as const;
