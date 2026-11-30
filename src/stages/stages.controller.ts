import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { Roles } from '../common/auth/roles.decorator.js';
import {
  CreatePatternStageDto,
  CreateStageDto,
  UpdatePatternStageDto,
  UpdateStageDto,
} from './dto/stage.dto.js';
import { type StagesBoard, StagesService } from './stages.service.js';

/**
 * Colunas do Kanban — board pessoal do vendedor e padrão da corporação.
 *
 * Divide o prefixo `/stages` com o resto do funil: `/stages` é do vendedor
 * (o board que ele organiza) e `/stages/pattern` é do Administrador (o
 * padrão que a corporação usa).
 */
@ApiTags('stages')
@ApiCookieAuth('np_session')
@Controller('stages')
export class StagesController {
  constructor(private readonly stages: StagesService) {}

  @Get()
  @Roles('ADMIN', 'VENDEDOR')
  @ApiOperation({
    summary: 'Board de colunas do vendedor e padrão da corporação',
    description:
      'Devolve as colunas pessoais do usuário (o Kanban que ele vê) e as colunas canônicas do padrão. Na primeira leitura o padrão é clonado para o board do vendedor.',
  })
  @ApiResponse({ status: 200, description: 'Colunas pessoais + padrão.' })
  @ApiResponse({ status: 403, description: 'Perfil sem permissão.' })
  board(@CurrentUser() user: AuthUser): Promise<StagesBoard> {
    return this.stages.board(user);
  }

  @Post()
  @Roles('VENDEDOR')
  @ApiOperation({
    summary: 'Cria uma coluna pessoal no Kanban do vendedor',
    description:
      'A coluna pode ser ancorada (`canonical_code`) em uma coluna do padrão ou ficar sem âncora.',
  })
  @ApiResponse({ status: 201, description: 'Coluna criada.' })
  @ApiResponse({ status: 403, description: 'Perfil sem permissão.' })
  @ApiResponse({ status: 422, description: '`CANONICAL_CODE_NOT_FOUND` — a âncora não existe.' })
  create(
    @Body() dto: CreateStageDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.stages.create(user, dto);
  }

  @Patch(':id')
  @Roles('VENDEDOR')
  @ApiOperation({ summary: 'Edita uma coluna pessoal do vendedor' })
  @ApiResponse({ status: 200, description: 'Coluna atualizada.' })
  @ApiResponse({ status: 403, description: 'A coluna não é do vendedor.' })
  @ApiResponse({ status: 404, description: '`STAGE_NOT_FOUND`.' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateStageDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.stages.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(200)
  @Roles('VENDEDOR')
  @ApiOperation({
    summary: 'Exclui uma coluna pessoal do vendedor',
    description: 'Coluna com card é recusada com 422 `STAGE_NOT_EMPTY`.',
  })
  @ApiResponse({ status: 200, description: 'Coluna excluída.' })
  @ApiResponse({ status: 403, description: 'A coluna não é do vendedor.' })
  @ApiResponse({ status: 422, description: '`STAGE_NOT_EMPTY` — a coluna ainda tem cards.' })
  remove(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.stages.remove(user, id);
  }

  // ------------------------------------------------------------------ padrão

  @Get('pattern')
  @Roles('ADMIN', 'VENDEDOR')
  @ApiOperation({
    summary: 'Colunas canônicas do padrão da corporação',
    description:
      'O vendedor enxerga o padrão para ancorar as colunas pessoais; só o Administrador altera.',
  })
  @ApiResponse({ status: 200, description: 'Colunas do padrão.' })
  listPattern(@CurrentUser() user: AuthUser) {
    return this.stages.listPattern(user.tenantId);
  }

  @Post('pattern')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Cria uma coluna do padrão (Administrador)' })
  @ApiResponse({ status: 201, description: 'Coluna do padrão criada.' })
  @ApiResponse({ status: 409, description: '`CODE_ALREADY_EXISTS`.' })
  createPattern(
    @Body() dto: CreatePatternStageDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.stages.createPattern(user, dto);
  }

  @Patch('pattern/:id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Edita uma coluna do padrão (Administrador)' })
  @ApiResponse({ status: 200, description: 'Coluna do padrão atualizada.' })
  @ApiResponse({ status: 403, description: 'Perfil sem permissão.' })
  updatePattern(
    @Param('id') id: string,
    @Body() dto: UpdatePatternStageDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.stages.updatePattern(user, id, dto);
  }

  @Delete('pattern/:id')
  @HttpCode(200)
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Exclui uma coluna do padrão (Administrador)' })
  @ApiResponse({ status: 200, description: 'Coluna do padrão excluída.' })
  @ApiResponse({ status: 422, description: '`STAGE_NOT_EMPTY` ou `LOSS_STAGE_PROTECTED`.' })
  removePattern(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.stages.removePattern(user, id);
  }
}
