import { BusinessException } from '../common/errors/business.exception.js';

/**
 * Códigos de erro do Financeiro (contrato com `frontend/src/features/finance`).
 *
 * O frontend reage ao `code`, nunca à frase: `DEAL_NOT_WON` (ou 404) vira
 * "Este negócio saiu de Ganho", `INVOICE_NUMBER_TAKEN` vira "Nota fiscal já
 * registrada" e `VERSION_CONFLICT` vira "Este faturamento mudou".
 */
export const FINANCE_ERROR_CODES = {
  dealNotWon: 'DEAL_NOT_WON',
  invoiceNotOpen: 'INVOICE_NOT_OPEN',
  invoiceNotFound: 'INVOICE_NOT_FOUND',
  invoiceNumberTaken: 'INVOICE_NUMBER_TAKEN',
  versionConflict: 'VERSION_CONFLICT',
  leadNotFound: 'LEAD_NOT_FOUND',
  userNotFound: 'USER_NOT_FOUND',
  validation: 'VALIDATION_ERROR',
} as const;

export function leadNotFound(): BusinessException {
  return new BusinessException(
    404,
    FINANCE_ERROR_CODES.leadNotFound,
    'Lead não encontrado nesta corporação.',
  );
}

/** Negócio fora de Ganho: 404 na leitura, 422 nas escritas. */
export function dealNotWon(status: 404 | 422): BusinessException {
  return new BusinessException(
    status,
    FINANCE_ERROR_CODES.dealNotWon,
    'Este negócio saiu de Ganho. As parcelas ficam guardadas e voltam quando ele voltar a Ganho.',
  );
}

export function invoiceNotFound(): BusinessException {
  return new BusinessException(
    404,
    FINANCE_ERROR_CODES.invoiceNotFound,
    'Parcela não encontrada neste negócio.',
  );
}

export function invoiceNotOpen(installment?: number): BusinessException {
  return new BusinessException(
    422,
    FINANCE_ERROR_CODES.invoiceNotOpen,
    'Só parcelas em aberto podem ser alteradas, pagas ou canceladas.',
    installment === undefined ? undefined : { installment },
  );
}

export function invoiceNumberTaken(
  invoiceNumber: string,
  companyName: string,
): BusinessException {
  return new BusinessException(
    409,
    FINANCE_ERROR_CODES.invoiceNumberTaken,
    `A NF ${invoiceNumber} já está em outro negócio. Confira o número.`,
    { invoice_number: invoiceNumber, company_name: companyName },
  );
}

export function versionConflict(): BusinessException {
  return new BusinessException(
    409,
    FINANCE_ERROR_CODES.versionConflict,
    'Outra pessoa alterou o faturamento enquanto você editava. Recarregue para ver a versão atual.',
  );
}

export function userNotFound(): BusinessException {
  return new BusinessException(
    404,
    FINANCE_ERROR_CODES.userNotFound,
    'Usuário não encontrado nesta corporação.',
  );
}

export function financeValidation(
  message: string,
  details?: unknown,
): BusinessException {
  return new BusinessException(
    400,
    FINANCE_ERROR_CODES.validation,
    message,
    details,
  );
}
