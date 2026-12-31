import type {
  CompanySize,
  LeadTemperature,
  TenantSector,
} from '../../generated/prisma/client.js';
import type { TenantLeadResponse } from '../../leads/leads.mapper.js';

/** Filtros oficiais aceitos por `GET /v1/cnpj`. */
export const ALLOWED_CNPJ_FILTERS = [
  'atividade_principal_id',
  'atividade_secundaria_id',
  'atividade_id',
  'natureza_juridica_id',
  'razao_social',
  'nome_fantasia',
  'pais_id',
  'estado_id',
  'cidade_id',
  'cep',
  'situacao_cadastral',
  'data_situacao_cadastral_de',
  'data_situacao_cadastral_ate',
  'porte_id',
  'socio_nome',
  'socio_cpf_cnpj',
  'data_inicio_atividade_de',
  'data_inicio_atividade_ate',
  // interruptores (valor "true")
  'mei',
  'somente_mei',
  'excluir_mei',
  'somente_simples',
  'excluir_simples',
  'somente_matriz',
  'somente_filial',
  'com_telefone',
  'somente_fixo',
  'somente_celular',
  'com_email',
  // valores e faixas
  'bairro',
  'ddd',
  'termo',
  'capital_social_min',
  'capital_social_max',
] as const;

export type CnpjApiFilterKey = (typeof ALLOWED_CNPJ_FILTERS)[number];

/** Filtros que podem gerar `503 consulta_demorou_demais` quando combinados com `estado_id=SP`. */
export const HEAVY_SP_COMBINATION_FILTERS: readonly CnpjApiFilterKey[] = [
  'atividade_principal_id',
  'atividade_secundaria_id',
  'atividade_id',
  'cidade_id',
  'cep',
  'razao_social',
  'nome_fantasia',
  'socio_nome',
  'socio_cpf_cnpj',
  'natureza_juridica_id',
];

export type CnpjApiFilters = Partial<Record<CnpjApiFilterKey, string>>;

export interface CnpjApiTokenResponse {
  access_token: string;
  token_type?: string;
  expires_in?: number;
}

export interface CnpjApiAtividade {
  id?: string | null;
  descricao?: string | null;
}

export interface CnpjApiSocio {
  nome?: string | null;
  cpf_cnpj_socio?: string | null;
  data_entrada?: string | null;
  faixa_etaria?: string | null;
  qualificacao_socio?: {
    id?: number | string | null;
    descricao?: string | null;
  } | null;
  tipo?: string | null;
}

export interface CnpjApiEstabelecimento {
  cnpj?: string | null;
  nome_fantasia?: string | null;
  tipo?: string | null;
  situacao_cadastral?: string | null;
  data_situacao_cadastral?: string | null;
  data_inicio_atividade?: string | null;
  tipo_logradouro?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  cep?: string | null;
  ddd1?: string | null;
  telefone1?: string | null;
  ddd2?: string | null;
  telefone2?: string | null;
  email?: string | null;
  estado?: { sigla?: string | null; nome?: string | null } | null;
  cidade?: { id?: number | null; nome?: string | null } | null;
  atividade_principal?: CnpjApiAtividade | null;
  atividades_secundarias?: CnpjApiAtividade[] | null;
}

export interface CnpjApiRecord {
  cnpj_raiz?: string | null;
  razao_social?: string | null;
  capital_social?: string | number | null;
  natureza_juridica?: { id?: string | null; descricao?: string | null } | null;
  porte?: { id?: string | null; descricao?: string | null } | null;
  simples?: {
    simples?: string | null;
    mei?: string | null;
    data_opcao_simples?: string | null;
    data_opcao_mei?: string | null;
  } | null;
  estabelecimento?: CnpjApiEstabelecimento | null;
  socios?: CnpjApiSocio[] | null;
  atualizado_em?: string | null;
}

export interface CnpjApiPagination {
  limite: number;
  total: number | null;
  total_limitado: boolean | null;
  tem_proxima_pagina: boolean;
  tem_pagina_anterior: boolean;
  cursor_consulta_atual: string | null;
  cursor_pagina_atual: string | null;
  proximo_cursor: string | null;
  cursor_anterior: string | null;
}

export interface CnpjApiSearchResponse {
  paginacao: CnpjApiPagination;
  filtros_disponiveis?: string[];
  filtros_aplicados?: Record<string, string | string[]>;
  data: string[];
}

export interface CnpjApiQuotaInfo {
  quotaLimit: number | null;
  quotaRemaining: number | null;
  rateLimitLimit: number | null;
  rateLimitRemaining: number | null;
}

export interface CnpjApiLookupResult {
  record: CnpjApiRecord;
  etag: string | null;
  cached304: boolean;
  quota: CnpjApiQuotaInfo;
}

export interface CnpjCaptureSocio {
  name: string;
  role: string | null;
  ageRange: string | null;
  entryDate: string | null;
}

export interface CnpjCaptureCandidate {
  cnpj: string;
  companyName: string | null;
  tradeName: string | null;
  situacaoCadastral: string | null;
  openingDate: string | null;
  establishmentType: 'MATRIZ' | 'FILIAL' | null;
  primaryCnae: string | null;
  cnaeDescription: string | null;
  capitalSocial: number | null;
  companySize: CompanySize | null;
  companySizeLabel: string | null;
  naturezaJuridica: string | null;
  sector: TenantSector;
  phone1: string | null;
  phone2: string | null;
  email: string | null;
  postalCode: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  simplesOptante: boolean | null;
  meiOptante: boolean | null;
  socios: CnpjCaptureSocio[];
  alreadyInPool: boolean;
  cached304: boolean;
  enrichmentFailed?: boolean;
}

export interface CnpjApiHealthResponse {
  status: 'ok' | 'degradado' | string;
  versao?: string;
  verificado_em?: string;
  bases?: {
    cnpj?: {
      ok: boolean;
      estabelecimentos?: number;
      mes_dump?: string;
    };
    contas?: { ok: boolean };
    uso?: { ok: boolean };
  };
}

export interface CnpjApiStateItem {
  id: string;
  nome: string;
}

export interface CnpjApiCityItem {
  id: string;
  nome: string;
}

export interface CnpjApiCnaeItem {
  codigo: string;
  descricao: string;
  divisao?: string;
  grupo?: string;
  classe?: string;
}

export interface CnpjApiLegalNatureItem {
  id: string;
  descricao: string;
}

export interface CnpjApiSituationItem {
  id: string;
  descricao: string;
}

export interface CnpjCaptureStatusResponse {
  enabled: boolean;
  baseUrl: string;
  quota: CnpjApiQuotaInfo | null;
  health: CnpjApiHealthResponse | null;
}

export interface CnpjCaptureLookupResponse {
  item: CnpjCaptureCandidate;
  quota: CnpjApiQuotaInfo;
}

export interface CnpjCaptureSearchResult {
  items: CnpjCaptureCandidate[];
  pagination: CnpjApiPagination;
  filtersApplied: Record<string, string | string[]>;
  quota: CnpjApiQuotaInfo;
  warnings: string[];
}

export interface CnpjCaptureImportItemSkipped {
  cnpj: string;
  reason: string;
}

export interface CnpjCaptureImportItemFailed {
  cnpj: string;
  reason: string;
}

export interface CnpjCaptureImportResult {
  importedCount: number;
  skippedCount: number;
  failedCount: number;
  items: TenantLeadResponse[];
  skipped: CnpjCaptureImportItemSkipped[];
  failed: CnpjCaptureImportItemFailed[];
}

export interface CnpjCaptureBatchImportResult extends CnpjCaptureImportResult {
  pagesVisited: number;
  nextCursor: string | null;
  hasMore: boolean;
  quota: CnpjApiQuotaInfo | null;
}

export interface ImportCnpjOptions {
  customSector?: string | null;
  temperature?: LeadTemperature;
}
