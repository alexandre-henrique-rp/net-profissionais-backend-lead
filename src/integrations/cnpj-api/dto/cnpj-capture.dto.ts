import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { LeadTemperature } from '../../../generated/prisma/client.js';

const DATE_ISO_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const trimOrUndefined = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const normalizeCnaeCsv = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const unique = Array.from(
    new Set(
      value
        .split(',')
        .map((part) => part.replace(/\D/g, '').trim())
        .filter(Boolean),
    ),
  );
  return unique.length > 0 ? unique.join(',') : undefined;
};

/** Filtros oficiais suportados nativamente por `GET /v1/cnpj`. */
export class CnpjCaptureFiltersDto {
  @ApiPropertyOptional({
    example: 'SOLAR,ENERGIA',
    description:
      'De 1 a 10 termos (mín. 3 letras) separados por vírgula para buscar em Razão Social OU Nome Fantasia.',
  })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  termo?: string;

  @ApiPropertyOptional({
    example: '6201501,6203100',
    description: 'Um ou até 20 códigos CNAE principais de 7 dígitos separados por vírgula.',
  })
  @Transform(normalizeCnaeCsv)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^\d{7}(,\d{7}){0,19}$/, {
    message: 'atividade_principal_id deve conter de 1 a 20 códigos CNAE de 7 dígitos separados por vírgula.',
  })
  atividade_principal_id?: string;

  @ApiPropertyOptional({
    example: '6202300,6204000',
    description: 'Um ou até 20 códigos CNAE secundários de 7 dígitos separados por vírgula.',
  })
  @Transform(normalizeCnaeCsv)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^\d{7}(,\d{7}){0,19}$/, {
    message: 'atividade_secundaria_id deve conter de 1 a 20 códigos CNAE de 7 dígitos separados por vírgula.',
  })
  atividade_secundaria_id?: string;

  @ApiPropertyOptional({
    example: '6201501',
    description: 'Um ou até 20 códigos CNAE (principal ou secundário) de 7 dígitos separados por vírgula.',
  })
  @Transform(normalizeCnaeCsv)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(/^\d{7}(,\d{7}){0,19}$/, {
    message: 'atividade_id deve conter de 1 a 20 códigos CNAE de 7 dígitos separados por vírgula.',
  })
  atividade_id?: string;

  @ApiPropertyOptional({ example: '2062' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(10)
  natureza_juridica_id?: string;

  @ApiPropertyOptional({ example: 'SOLAR' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  razao_social?: string;

  @ApiPropertyOptional({ example: 'VILLA' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nome_fantasia?: string;

  @ApiPropertyOptional({ example: '105' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(10)
  pais_id?: string;

  @ApiPropertyOptional({ example: 'MG' })
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim().toUpperCase();
    return trimmed.length > 0 ? trimmed : undefined;
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{2}$/, { message: 'estado_id deve ter 2 letras (ex.: MG).' })
  estado_id?: string;

  @ApiPropertyOptional({
    example: '7107,6001',
    description: 'Um ou até 50 códigos de município separados por vírgula.',
  })
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const normalized = value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .join(',');
    return normalized.length > 0 ? normalized : undefined;
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(/^\d+(,\d+){0,49}$/, {
    message: 'cidade_id deve conter de 1 a 50 códigos numéricos separados por vírgula.',
  })
  cidade_id?: string;

  @ApiPropertyOptional({
    example: '01001000,30140071',
    description: 'Um ou até 10 CEPs de 7 a 8 dígitos separados por vírgula.',
  })
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const unique = Array.from(
      new Set(
        value
          .split(',')
          .map((part) => part.replace(/\D/g, '').trim())
          .filter(Boolean),
      ),
    );
    return unique.length > 0 ? unique.join(',') : undefined;
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Matches(/^\d{7,8}(,\d{7,8}){0,9}$/, {
    message: 'cep deve conter de 1 a 10 CEPs numéricos de 7 a 8 dígitos separados por vírgula.',
  })
  cep?: string;

  @ApiPropertyOptional({
    example: 'CENTRO,SAVASSI',
    description: 'De 1 a 20 bairros separados por vírgula.',
  })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(600)
  bairro?: string;

  @ApiPropertyOptional({
    example: '11,31',
    description: 'De 1 a 20 DDDs de 2 dígitos separados por vírgula.',
  })
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const unique = Array.from(
      new Set(
        value
          .split(',')
          .map((part) => part.replace(/\D/g, '').trim())
          .filter(Boolean),
      ),
    );
    return unique.length > 0 ? unique.join(',') : undefined;
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(/^\d{2}(,\d{2}){0,19}$/, {
    message: 'ddd deve conter códigos de 2 dígitos separados por vírgula.',
  })
  ddd?: string;

  @ApiPropertyOptional({ example: 50000 })
  @Type(() => Number)
  @IsOptional()
  @IsNumber()
  @Min(0)
  capital_social_min?: number;

  @ApiPropertyOptional({ example: 500000 })
  @Type(() => Number)
  @IsOptional()
  @IsNumber()
  @Min(0)
  capital_social_max?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  mei?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  somente_mei?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  excluir_mei?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  somente_simples?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  excluir_simples?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  somente_matriz?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  somente_filial?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  com_telefone?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  somente_fixo?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  somente_celular?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  com_email?: boolean;

  @ApiPropertyOptional({ example: '02' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(4)
  situacao_cadastral?: string;

  @ApiPropertyOptional({ example: '2020-01-01' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @Matches(DATE_ISO_PATTERN, {
    message: 'data_situacao_cadastral_de deve estar no formato AAAA-MM-DD.',
  })
  data_situacao_cadastral_de?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @Matches(DATE_ISO_PATTERN, {
    message: 'data_situacao_cadastral_ate deve estar no formato AAAA-MM-DD.',
  })
  data_situacao_cadastral_ate?: string;

  @ApiPropertyOptional({ example: '01' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(4)
  porte_id?: string;

  @ApiPropertyOptional({ example: 'CARLOS SILVA' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  socio_nome?: string;

  @ApiPropertyOptional({ example: '12345678901' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(20)
  socio_cpf_cnpj?: string;

  @ApiPropertyOptional({ example: '2020-01-01' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @Matches(DATE_ISO_PATTERN, {
    message: 'data_inicio_atividade_de deve estar no formato AAAA-MM-DD.',
  })
  data_inicio_atividade_de?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @Matches(DATE_ISO_PATTERN, {
    message: 'data_inicio_atividade_ate deve estar no formato AAAA-MM-DD.',
  })
  data_inicio_atividade_ate?: string;
}

export class SearchCnpjCaptureDto extends CnpjCaptureFiltersDto {
  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limite?: number;

  @ApiPropertyOptional({ description: 'Cursor retornado na página anterior.' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  cursor?: string;

  @ApiPropertyOptional({
    default: true,
    description: 'Quando verdadeiro, consulta os dados completos de cada CNPJ (com cache ETag/304).',
  })
  @IsOptional()
  @IsBoolean()
  enrich?: boolean;
}

export class ImportCnpjCaptureDto {
  @ApiProperty({ type: [String], example: ['00000000000191'] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  cnpjs!: string[];

  @ApiPropertyOptional({ example: 'instaladores', maxLength: 80 })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  custom_sector?: string;

  @ApiPropertyOptional({ enum: LeadTemperature, default: LeadTemperature.MORNO })
  @IsOptional()
  @IsEnum(LeadTemperature)
  temperature?: LeadTemperature;
}

export class ImportBatchCnpjCaptureDto extends CnpjCaptureFiltersDto {
  @ApiPropertyOptional({ default: 25, minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  max_leads?: number;

  @ApiPropertyOptional({ description: 'Cursor inicial para continuar uma captura anterior.' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  cursor?: string;

  @ApiPropertyOptional({ example: 'instaladores', maxLength: 80 })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  custom_sector?: string;

  @ApiPropertyOptional({ enum: LeadTemperature, default: LeadTemperature.MORNO })
  @IsOptional()
  @IsEnum(LeadTemperature)
  temperature?: LeadTemperature;
}

export class ListCnpjStatesQueryDto {
  @ApiPropertyOptional({ example: 'minas' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  nome?: string;
}

export class ListCnpjCitiesQueryDto {
  @ApiPropertyOptional({ example: 'SP' })
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim().toUpperCase();
    return trimmed.length > 0 ? trimmed : undefined;
  })
  @IsOptional()
  @IsString()
  @MaxLength(4)
  estado_id?: string;

  @ApiPropertyOptional({ example: 'campinas' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  nome?: string;
}

export class ListCnpjCnaesQueryDto {
  @ApiPropertyOptional({
    example: 'ti',
    description: 'Busca dinâmica por código, prefixo ou proximidade terminológica.',
  })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ example: '6203' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @Matches(/^\d{2,7}$/, {
    message: 'prefixo: informe de 2 a 7 dígitos (ex.: 62).',
  })
  prefixo?: string;

  @ApiPropertyOptional({ example: 'licenciamento' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nome?: string;

  @ApiPropertyOptional({ default: 60, minimum: 1, maximum: 200 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class ListCnpjLegalNaturesQueryDto {
  @ApiPropertyOptional({
    example: 'limitada',
    description: 'Filtra por código ou parte da descrição (sem acentos).',
  })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ example: 'limitada' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nome?: string;
}
