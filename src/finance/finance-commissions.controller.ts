import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { Roles } from '../common/auth/roles.decorator.js';
import {
  DefaultRateDto,
  GoalAmountDto,
  MarkPayoutDto,
  MonthQueryDto,
  UserRateDto,
} from './dto/commission.dto.js';
import { FinanceCommissionsService } from './finance-commissions.service.js';
import { FinanceGoalsService } from './finance-goals.service.js';
import type {
  CommissionPayoutResponse,
  CommissionsMonth,
  DefaultRateResponse,
  TeamGoalResponse,
  UndoPayoutResponse,
  UserGoalResponse,
  UserRateResponse,
} from './finance.types.js';

const UNAUTHORIZED = '`UNAUTHORIZED` — sessão ausente ou expirada.';
const FORBIDDEN = '`FORBIDDEN` — perfil sem acesso ao financeiro.';

/**
 * Comissões, percentuais e metas (`Tela 09-C`, ADR-011).
 *
 * ⚠️ `PUT goals/team` é declarado **antes** de `PUT goals/:userId`: o Express
 * casa na ordem de registro e `team` seria lido como `:userId`.
 */
@ApiTags('finance')
@ApiCookieAuth('np_session')
@Controller('finance')
export class FinanceCommissionsController {
  constructor(
    private readonly commissions: FinanceCommissionsService,
    private readonly goals: FinanceGoalsService,
  ) {}

  @Get('commissions')
  @Roles('FINANCEIRO', 'ADMIN')
  @ApiOperation({
    summary: 'Comissões e metas do mês',
    description:
      'Uma linha por pessoa com negócio ganho no mês (mês do ganho, America/Sao_Paulo) ou com meta no mês. ' +
      'A comissão soma `ticket × percentual vigente` de cada negócio; `diverged` indica que o valor atual difere do valor pago.',
  })
  @ApiResponse({
    status: 200,
    description: 'Comissões do mês (`CommissionsMonth`).',
  })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — mês ausente ou fora de `AAAA-MM`.',
  })
  @ApiResponse({ status: 401, description: UNAUTHORIZED })
  @ApiResponse({ status: 403, description: FORBIDDEN })
  async getMonth(
    @CurrentUser() user: AuthUser,
    @Query() query: MonthQueryDto,
  ): Promise<CommissionsMonth> {
    return this.commissions.getMonth(user, query.month);
  }

  @Put('commission-settings')
  @Roles('FINANCEIRO', 'ADMIN')
  @ApiOperation({
    summary: 'Percentual padrão de comissão da corporação',
    description:
      '0 a 100, até duas casas. 0% = a corporação ainda não paga comissão.',
  })
  @ApiResponse({ status: 200, description: '`{ default_rate }` gravado.' })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — percentual inválido.',
  })
  @ApiResponse({ status: 401, description: UNAUTHORIZED })
  @ApiResponse({ status: 403, description: FORBIDDEN })
  async setDefaultRate(
    @CurrentUser() user: AuthUser,
    @Body() dto: DefaultRateDto,
  ): Promise<DefaultRateResponse> {
    return this.commissions.setDefaultRate(user, dto.default_rate);
  }

  @Put('commissions/:userId/rate')
  @Roles('FINANCEIRO', 'ADMIN')
  @ApiOperation({
    summary: 'Percentual próprio de um vendedor',
    description: '`rate: null` volta ao percentual padrão da corporação.',
  })
  @ApiParam({ name: 'userId', description: 'Id do usuário.' })
  @ApiResponse({
    status: 200,
    description: '`{ user_id, rate, rate_source }` em vigor.',
  })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — percentual inválido.',
  })
  @ApiResponse({ status: 401, description: UNAUTHORIZED })
  @ApiResponse({ status: 403, description: FORBIDDEN })
  @ApiResponse({ status: 404, description: '`USER_NOT_FOUND`.' })
  async setUserRate(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Body() dto: UserRateDto,
  ): Promise<UserRateResponse> {
    return this.commissions.setUserRate(user, userId, dto.rate);
  }

  @Post('commissions/:userId/payouts')
  @HttpCode(201)
  @Roles('FINANCEIRO', 'ADMIN')
  @ApiOperation({
    summary: 'Marca a comissão do mês como paga',
    description:
      'Congela a base, o percentual e o valor da linha do mês. Idempotente: o mês já pago devolve o registro existente.',
  })
  @ApiParam({ name: 'userId', description: 'Id do vendedor.' })
  @ApiResponse({
    status: 201,
    description: 'Pagamento registrado (ou o já existente).',
  })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — mês ou data inválida.',
  })
  @ApiResponse({ status: 401, description: UNAUTHORIZED })
  @ApiResponse({ status: 403, description: FORBIDDEN })
  @ApiResponse({ status: 404, description: '`USER_NOT_FOUND`.' })
  async markPaid(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Body() dto: MarkPayoutDto,
  ): Promise<CommissionPayoutResponse> {
    return this.commissions.markPaid(user, userId, dto);
  }

  @Delete('commissions/:userId/payouts/:month')
  @Roles('FINANCEIRO', 'ADMIN')
  @ApiOperation({
    summary: 'Desfaz o pagamento da comissão do mês',
    description: '`deleted: false` quando o mês não estava pago.',
  })
  @ApiParam({ name: 'userId', description: 'Id do vendedor.' })
  @ApiParam({ name: 'month', description: 'Mês da comissão (`AAAA-MM`).' })
  @ApiResponse({ status: 200, description: '`{ deleted }`.' })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — mês fora de `AAAA-MM`.',
  })
  @ApiResponse({ status: 401, description: UNAUTHORIZED })
  @ApiResponse({ status: 403, description: FORBIDDEN })
  @ApiResponse({ status: 404, description: '`USER_NOT_FOUND`.' })
  async undoPayout(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Param('month') month: string,
  ): Promise<UndoPayoutResponse> {
    return this.commissions.undoPayout(user, userId, month);
  }

  @Put('goals/team')
  @Roles('FINANCEIRO', 'ADMIN')
  @ApiOperation({
    summary: 'Meta do time no mês',
    description: 'Gravada no primeiro dia do mês; `amount: null` apaga a meta.',
  })
  @ApiResponse({ status: 200, description: '`{ month, amount }` gravado.' })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — mês ou valor inválido.',
  })
  @ApiResponse({ status: 401, description: UNAUTHORIZED })
  @ApiResponse({ status: 403, description: FORBIDDEN })
  async setTeamGoal(
    @CurrentUser() user: AuthUser,
    @Query() query: MonthQueryDto,
    @Body() dto: GoalAmountDto,
  ): Promise<TeamGoalResponse> {
    return this.goals.setTeamGoal(user.tenantId, query.month, dto.amount);
  }

  @Put('goals/:userId')
  @Roles('FINANCEIRO', 'ADMIN')
  @ApiOperation({
    summary: 'Meta de um vendedor no mês',
    description: 'Gravada no primeiro dia do mês; `amount: null` apaga a meta.',
  })
  @ApiParam({ name: 'userId', description: 'Id do vendedor.' })
  @ApiResponse({
    status: 200,
    description: '`{ user_id, month, amount }` gravado.',
  })
  @ApiResponse({
    status: 400,
    description: '`VALIDATION_ERROR` — mês ou valor inválido.',
  })
  @ApiResponse({ status: 401, description: UNAUTHORIZED })
  @ApiResponse({ status: 403, description: FORBIDDEN })
  @ApiResponse({ status: 404, description: '`USER_NOT_FOUND`.' })
  async setUserGoal(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Query() query: MonthQueryDto,
    @Body() dto: GoalAmountDto,
  ): Promise<UserGoalResponse> {
    return this.goals.setUserGoal(
      user.tenantId,
      userId,
      query.month,
      dto.amount,
    );
  }
}
