import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../../common/auth/auth.types.js';
import {
  CurrentTenant,
  CurrentUser,
} from '../../common/auth/current-user.decorator.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import type {
  CnpjCaptureBatchImportResult,
  CnpjCaptureImportResult,
  CnpjCaptureLookupResponse,
  CnpjCaptureSearchResult,
  CnpjCaptureStatusResponse,
} from './cnpj-api.types.js';
import { CnpjCaptureService } from './cnpj-capture.service.js';
import {
  ImportBatchCnpjCaptureDto,
  ImportCnpjCaptureDto,
  ListCnpjCitiesQueryDto,
  ListCnpjCnaesQueryDto,
  ListCnpjLegalNaturesQueryDto,
  ListCnpjStatesQueryDto,
  SearchCnpjCaptureDto,
} from './dto/cnpj-capture.dto.js';

/**
 * Módulo de Captura de Leads via API própria de CNPJ (`https://cnpj.kingdevtec.com`).
 */
@ApiTags('integrations')
@ApiCookieAuth('np_session')
@Controller('integrations/cnpj-capture')
@Roles('ADMIN', 'CAPTADOR', 'VENDEDOR')
export class CnpjCaptureController {
  constructor(private readonly capture: CnpjCaptureService) {}

  @Get('status')
  @ApiOperation({
    summary: 'Informa status, saúde da base e última cota da API de CNPJ',
  })
  @ApiResponse({ status: 200, description: 'Status atual da integração.' })
  getStatus(): Promise<CnpjCaptureStatusResponse> {
    return this.capture.getStatus();
  }

  @Get('states')
  @ApiOperation({ summary: 'Lista estados (UFs) da API de CNPJ (não consome cota)' })
  listStates(@Query() query: ListCnpjStatesQueryDto) {
    return this.capture.listStates(query.nome);
  }

  @Get('cities')
  @ApiOperation({ summary: 'Lista cidades da API de CNPJ (não consome cota)' })
  listCities(@Query() query: ListCnpjCitiesQueryDto) {
    return this.capture.listCities(query);
  }

  @Get('cnaes')
  @ApiOperation({ summary: 'Lista CNAEs da API de CNPJ (não consome cota)' })
  listCnaes(@Query() query: ListCnpjCnaesQueryDto) {
    return this.capture.listCnaes(query);
  }

  @Get('legal-natures')
  @ApiOperation({
    summary: 'Lista naturezas jurídicas da API de CNPJ (não consome cota)',
  })
  listLegalNatures(@Query() query: ListCnpjLegalNaturesQueryDto) {
    return this.capture.listLegalNatures(query);
  }

  @Get('situations')
  @ApiOperation({
    summary: 'Lista situações cadastrais da API de CNPJ (não consome cota)',
  })
  listSituations() {
    return this.capture.listSituations();
  }

  @Get('cnpj/:cnpj')
  @ApiOperation({
    summary: 'Consulta um CNPJ específico usando cache ETag/304',
  })
  @ApiParam({ name: 'cnpj', example: '00000000000191' })
  @ApiResponse({ status: 200, description: 'Dados cadastrais encontrados.' })
  @ApiResponse({ status: 404, description: 'CNPJ não encontrado.' })
  lookupSingle(
    @Param('cnpj') cnpj: string,
    @CurrentTenant() tenantId: string,
  ): Promise<CnpjCaptureLookupResponse> {
    return this.capture.lookupSingle(tenantId, cnpj);
  }

  @Post('search')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Busca CNPJs paginados por cursor com filtros oficiais da API',
  })
  @ApiResponse({ status: 200, description: 'Página de empresas encontradas.' })
  @ApiResponse({ status: 422, description: 'Filtro obrigatório ou desconhecido.' })
  @ApiResponse({ status: 503, description: 'Consulta demorou demais na API.' })
  search(
    @Body() dto: SearchCnpjCaptureDto,
    @CurrentTenant() tenantId: string,
  ): Promise<CnpjCaptureSearchResult> {
    return this.capture.search(tenantId, dto);
  }

  @Post('import')
  @HttpCode(201)
  @ApiOperation({
    summary: 'Importa CNPJs selecionados para o Pool de Leads',
  })
  @ApiResponse({ status: 201, description: 'Resumo da importação.' })
  importSelected(
    @Body() dto: ImportCnpjCaptureDto,
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<CnpjCaptureImportResult> {
    return this.capture.importCnpjs(tenantId, user.userId, dto);
  }

  @Post('import-batch')
  @HttpCode(201)
  @ApiOperation({
    summary: 'Percorre páginas via cursor e importa até N leads novos para o Pool',
  })
  @ApiResponse({ status: 201, description: 'Resumo da captura em lote.' })
  importBatch(
    @Body() dto: ImportBatchCnpjCaptureDto,
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<CnpjCaptureBatchImportResult> {
    return this.capture.importBatch(tenantId, user.userId, dto);
  }
}
