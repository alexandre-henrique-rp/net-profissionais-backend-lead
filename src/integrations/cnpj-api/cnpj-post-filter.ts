import { BusinessException } from '../../common/errors/business.exception.js';
import type { CnpjCaptureCandidate } from './cnpj-api.types.js';
import type { CnpjCaptureFiltersDto } from './dto/cnpj-capture.dto.js';

export interface CnpjPostFilterCriteria {
  bairros: string[];
  ddds: string[];
  capitalMin: number | null;
  capitalMax: number | null;
  somenteMei: boolean;
  excluirMei: boolean;
  somenteSimples: boolean;
  excluirSimples: boolean;
  somenteMatriz: boolean;
  somenteFilial: boolean;
  comTelefone: boolean;
  somenteFixo: boolean;
  somenteCelular: boolean;
  comEmail: boolean;
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function splitCsv(value?: string): string[] {
  if (!value) return [];
  return Array.from(
    new Set(
      value
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean),
    ),
  );
}

/**
 * Separa DDD e número local de um telefone armazenado como string numérica
 * (ex.: "11998887777" → `{ ddd: '11', local: '998887777' }`).
 */
export function extractPhoneParts(
  phone: string | null | undefined,
): { ddd: string | null; local: string } | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 8) return null;
  if (digits.length >= 10) {
    return {
      ddd: digits.slice(0, 2),
      local: digits.slice(2),
    };
  }
  return { ddd: null, local: digits };
}

/** Celular no padrão brasileiro: 9 dígitos iniciando em 9, ou 8 dígitos iniciando em 6–9. */
export function isMobilePhone(phone: string | null | undefined): boolean {
  const parts = extractPhoneParts(phone);
  if (!parts) return false;
  if (parts.local.length === 9) {
    return parts.local.startsWith('9');
  }
  if (parts.local.length === 8) {
    return /^[6-9]/.test(parts.local);
  }
  return false;
}

/** Telefone fixo no padrão brasileiro: 8 dígitos iniciando em 2–5. */
export function isLandlinePhone(phone: string | null | undefined): boolean {
  const parts = extractPhoneParts(phone);
  if (!parts) return false;
  return parts.local.length === 8 && /^[2-5]/.test(parts.local);
}

/**
 * Extrai e valida os critérios de pós-filtragem (campos ainda não suportados
 * nativamente por `GET /v1/cnpj`), rejeitando combinações contraditórias.
 */
export function extractPostFilterCriteria(dto: CnpjCaptureFiltersDto): {
  criteria: CnpjPostFilterCriteria;
  activeLabels: string[];
} {
  const bairros = splitCsv(dto.bairro).map(normalizeText).filter(Boolean);
  const ddds = splitCsv(dto.ddd)
    .map((d) => d.replace(/\D/g, ''))
    .filter((d) => d.length === 2);

  const capitalMin =
    typeof dto.capital_social_min === 'number' &&
    Number.isFinite(dto.capital_social_min)
      ? dto.capital_social_min
      : null;
  const capitalMax =
    typeof dto.capital_social_max === 'number' &&
    Number.isFinite(dto.capital_social_max)
      ? dto.capital_social_max
      : null;

  const somenteMei = dto.somente_mei === true;
  const excluirMei = dto.excluir_mei === true;
  const somenteSimples = dto.somente_simples === true;
  const excluirSimples = dto.excluir_simples === true;
  const somenteMatriz = dto.somente_matriz === true;
  const somenteFilial = dto.somente_filial === true;
  const comTelefone = dto.com_telefone === true;
  const somenteFixo = dto.somente_fixo === true;
  const somenteCelular = dto.somente_celular === true;
  const comEmail = dto.com_email === true;

  if (somenteMei && excluirMei) {
    throw new BusinessException(
      422,
      'CNPJ_CONFLICTING_FILTERS',
      'Não é possível combinar "Somente MEI" com "Excluir MEI".',
    );
  }
  if (somenteSimples && excluirSimples) {
    throw new BusinessException(
      422,
      'CNPJ_CONFLICTING_FILTERS',
      'Não é possível combinar "Somente Simples Nacional" com "Excluir Simples Nacional".',
    );
  }
  if (somenteMatriz && somenteFilial) {
    throw new BusinessException(
      422,
      'CNPJ_CONFLICTING_FILTERS',
      'Não é possível combinar "Somente matriz" com "Somente filial".',
    );
  }
  if (somenteFixo && somenteCelular) {
    throw new BusinessException(
      422,
      'CNPJ_CONFLICTING_FILTERS',
      'Não é possível combinar "Somente telefone fixo" com "Somente celular".',
    );
  }
  if (capitalMin !== null && capitalMax !== null && capitalMin > capitalMax) {
    throw new BusinessException(
      422,
      'CNPJ_CONFLICTING_FILTERS',
      'O capital social mínimo não pode ser maior que o capital social máximo.',
    );
  }

  const activeLabels: string[] = [];
  if (bairros.length > 0) activeLabels.push('Bairro');
  if (ddds.length > 0) activeLabels.push('DDD');
  if (capitalMin !== null || capitalMax !== null) {
    activeLabels.push('Capital social');
  }
  if (somenteMei) activeLabels.push('Somente MEI');
  if (excluirMei) activeLabels.push('Excluir MEI');
  if (somenteSimples) activeLabels.push('Somente Simples');
  if (excluirSimples) activeLabels.push('Excluir Simples');
  if (somenteMatriz) activeLabels.push('Somente matriz');
  if (somenteFilial) activeLabels.push('Somente filial');
  if (comTelefone) activeLabels.push('Com telefone');
  if (somenteFixo) activeLabels.push('Somente fixo');
  if (somenteCelular) activeLabels.push('Somente celular');
  if (comEmail) activeLabels.push('Com e-mail');

  return {
    criteria: {
      bairros,
      ddds,
      capitalMin,
      capitalMax,
      somenteMei,
      excluirMei,
      somenteSimples,
      excluirSimples,
      somenteMatriz,
      somenteFilial,
      comTelefone,
      somenteFixo,
      somenteCelular,
      comEmail,
    },
    activeLabels,
  };
}

/** Verifica se um candidato enriquecido atende a todos os filtros adicionais ativos. */
export function matchesPostFilter(
  candidate: CnpjCaptureCandidate,
  criteria: CnpjPostFilterCriteria,
): boolean {
  if (criteria.bairros.length > 0) {
    const neighborhood = candidate.neighborhood
      ? normalizeText(candidate.neighborhood)
      : '';
    if (!neighborhood) return false;
    if (!criteria.bairros.some((b) => neighborhood.includes(b))) {
      return false;
    }
  }

  if (criteria.ddds.length > 0) {
    const ddd1 = extractPhoneParts(candidate.phone1)?.ddd ?? null;
    const ddd2 = extractPhoneParts(candidate.phone2)?.ddd ?? null;
    const matchesDdd =
      (ddd1 !== null && criteria.ddds.includes(ddd1)) ||
      (ddd2 !== null && criteria.ddds.includes(ddd2));
    if (!matchesDdd) return false;
  }

  if (criteria.capitalMin !== null) {
    if (
      candidate.capitalSocial === null ||
      candidate.capitalSocial < criteria.capitalMin
    ) {
      return false;
    }
  }

  if (criteria.capitalMax !== null) {
    if (
      candidate.capitalSocial === null ||
      candidate.capitalSocial > criteria.capitalMax
    ) {
      return false;
    }
  }

  if (criteria.somenteMei && candidate.meiOptante !== true) return false;
  if (criteria.excluirMei && candidate.meiOptante === true) return false;

  if (criteria.somenteSimples && candidate.simplesOptante !== true) {
    return false;
  }
  if (criteria.excluirSimples && candidate.simplesOptante === true) {
    return false;
  }

  if (criteria.somenteMatriz && candidate.establishmentType !== 'MATRIZ') {
    return false;
  }
  if (criteria.somenteFilial && candidate.establishmentType !== 'FILIAL') {
    return false;
  }

  if (criteria.comTelefone && !candidate.phone1 && !candidate.phone2) {
    return false;
  }

  if (
    criteria.somenteFixo &&
    !isLandlinePhone(candidate.phone1) &&
    !isLandlinePhone(candidate.phone2)
  ) {
    return false;
  }

  if (
    criteria.somenteCelular &&
    !isMobilePhone(candidate.phone1) &&
    !isMobilePhone(candidate.phone2)
  ) {
    return false;
  }

  if (
    criteria.comEmail &&
    (!candidate.email || !candidate.email.includes('@'))
  ) {
    return false;
  }

  return true;
}
