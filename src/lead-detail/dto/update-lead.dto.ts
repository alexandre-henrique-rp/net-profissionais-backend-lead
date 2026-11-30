import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  CompanySize,
  LeadSpecialDateType,
  LeadTemperature,
} from '../../generated/prisma/client.js';

/** Só os dígitos do telefone — aceita a máscara que o vendedor digita. */
function digitos(value: unknown): unknown {
  return typeof value === 'string' ? value.replace(/\D/g, '') : value;
}

/**
 * Dados fiscais e de endereço do lead — a aba "Empresa e fiscal" do diálogo
 * `Tela 07-D.Overlays`.
 *
 * O `Lead` é a **identidade global** do cliente: os campos daqui valem para
 * todas as corporações que servem o mesmo documento (ADR-003).
 */
export class UpdateLeadCompanyDto {
  @ApiPropertyOptional({ example: 'Solar Villa Comércio LTDA', maxLength: 160 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(160)
  company_name?: string;

  @ApiPropertyOptional({ example: 'Villa Material', maxLength: 160 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(160)
  trade_name?: string;

  @ApiPropertyOptional({ example: '4663-01/00', maxLength: 20 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(20)
  primary_cnae?: string;

  @ApiPropertyOptional({ example: '01310-100', maxLength: 9 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(9)
  postal_code?: string;

  @ApiPropertyOptional({ example: 'Av. Paulista', maxLength: 160 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(160)
  street?: string;

  @ApiPropertyOptional({ example: '1578', maxLength: 20 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(20)
  number?: string;

  @ApiPropertyOptional({ example: 'Conj. 42', maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(120)
  complement?: string;

  @ApiPropertyOptional({ example: 'Bela Vista', maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(120)
  neighborhood?: string;

  @ApiPropertyOptional({ example: 'São Paulo', maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(120)
  city?: string;

  @ApiPropertyOptional({ example: 'SP', minLength: 2, maxLength: 2 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsOptional()
  @IsString()
  @Min(2)
  @MaxLength(2)
  state?: string;

  @ApiPropertyOptional({ enum: CompanySize, example: CompanySize.EPP })
  @IsOptional()
  @IsEnum(CompanySize)
  company_size?: CompanySize;

  @ApiPropertyOptional({ example: 250000, minimum: 0 })
  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(0)
  capital_social?: number;

  @ApiPropertyOptional({ enum: LeadTemperature, example: LeadTemperature.QUENTE })
  @IsOptional()
  @IsEnum(LeadTemperature)
  temperature?: LeadTemperature;
}

/**
 * Contato do lead — dado pessoal **do tenant** (escopado por `tenantId`).
 *
 * Sem `id`, o contato é novo; com `id`, ele é atualizado. A remoção tem rota
 * própria (`DELETE /leads/:id/contacts/:contactId`) para não apagar por
 * omissão: uma lista enviada sem um contato não pode significar "delete".
 */
export class UpdateLeadContactDto {
  @ApiPropertyOptional({ description: 'Id do contato; ausente = contato novo.' })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ example: 'Marcos Dias', maxLength: 160 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(160)
  name: string;

  @ApiPropertyOptional({ example: 'Sócio', maxLength: 80 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(80)
  role?: string;

  @ApiPropertyOptional({ example: '11988887777', maxLength: 20 })
  @Transform(({ value }) => digitos(value))
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;

  @ApiPropertyOptional({ example: 'marcos@solarvilla.com.br' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  is_primary?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  is_decision_maker?: boolean;
}

/** Data especial do lead — aniversário de sócio ou da empresa (também do tenant). */
export class UpdateLeadSpecialDateDto {
  @ApiPropertyOptional({ description: 'Id da data; ausente = data nova.' })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ enum: LeadSpecialDateType })
  @IsEnum(LeadSpecialDateType)
  date_type: LeadSpecialDateType;

  @ApiProperty({ example: '02/11', description: 'Dia e mês no formato DD/MM.' })
  @Matches(/^\d{2}\/\d{2}$/, {
    message: 'day_month deve estar no formato DD/MM.',
  })
  day_month: string;

  @ApiPropertyOptional({ example: 'Aniversário da empresa', maxLength: 200 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string;
}

/**
 * Corpo do `PATCH /leads/:id` — botão "Editar dados" da gaveta do lead
 * (`Tela 07-D.Overlays`, T5).
 *
 * `cnpj` e `cpf` são **recusados** (400): o documento identifica o lead e o
 * `upsert` do webhook depende dele — trocar a identidade quebraria a
 * deduplicação e poderia Passagear o cliente de uma corporação para outra
 * (ADR-003).
 */
export class UpdateLeadDto {
  @ApiPropertyOptional({ type: UpdateLeadCompanyDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateLeadCompanyDto)
  lead?: UpdateLeadCompanyDto;

  @ApiPropertyOptional({ type: [UpdateLeadContactDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateLeadContactDto)
  contacts?: UpdateLeadContactDto[];

  @ApiPropertyOptional({ type: [UpdateLeadSpecialDateDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateLeadSpecialDateDto)
  special_dates?: UpdateLeadSpecialDateDto[];

  @ApiProperty({
    example: 3,
    description:
      'Versão atual do card — controle de concorrência otimista. Desconfia se a ficha mudou em outra aba.',
  })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  version: number;

  @ApiPropertyOptional({
    description: 'Recusado: o documento identifica o lead e não muda por edição.',
    enum: [''],
  })
  @IsOptional()
  @IsString({ message: 'O CNPJ identifica o lead e não pode ser alterado por edição.' })
  @MaxLength(0, {
    message: 'O CNPJ identifica o lead e não pode ser alterado por edição.',
  })
  cnpj?: never;

  @ApiPropertyOptional({
    description: 'Recusado: o documento identifica o lead e não muda por edição.',
    enum: [''],
  })
  @IsOptional()
  @IsString({ message: 'O CPF identifica o lead e não pode ser alterado por edição.' })
  @MaxLength(0, {
    message: 'O CPF identifica o lead e não pode ser alterado por edição.',
  })
  cpf?: never;
}
