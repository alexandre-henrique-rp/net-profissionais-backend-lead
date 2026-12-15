import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { SearchQueryDto } from './dto/search-query.dto.js';
import { SearchService, type SearchResponse } from './search.service.js';

/**
 * Busca geral (`GET /search`).
 *
 * Um endpoint só para os três grupos: uma chamada, um estado de carregamento
 * e o agrupamento decidido no backend. O escopo de quem pergunta é aplicado na
 * query — nenhum grupo devolve o que a pessoa não pode ver.
 */
@ApiTags('search')
@ApiCookieAuth('np_session')
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get()
  @ApiOperation({
    summary: 'Busca geral em leads, agenda e tarefas',
    description:
      'Devolve os grupos `leads`, `agenda` e `tarefas`, com limite por grupo (padrão 5, teto 10) e teto de 20 itens na resposta.',
  })
  @ApiResponse({ status: 200, description: 'Grupos encontrados.' })
  @ApiResponse({
    status: 400,
    description: 'Termo com menos de 2 ou mais de 120 caracteres.',
  })
  @ApiResponse({ status: 401, description: 'Sessão ausente ou expirada.' })
  find(
    @Query() query: SearchQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SearchResponse> {
    return this.search.search(user, query);
  }
}
