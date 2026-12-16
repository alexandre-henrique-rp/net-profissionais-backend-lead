import {
  Controller,
  HttpCode,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth.types.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import {
  MAX_TASK_IMPORT_BYTES,
  TaskImportService,
  type UploadedTaskCsv,
} from './task-import.service.js';

/** Importação de um export de CSV do sistema antigo para uma página nova. */
@ApiTags('tasks')
@ApiCookieAuth('np_session')
@Controller('tasks')
export class TaskImportController {
  constructor(private readonly importer: TaskImportService) {}

  @Post('import')
  @HttpCode(201)
  @UseInterceptors(
    FileInterceptor('file', {
      // Limite grosso do Multer (proteção de memória); a regra dos 5 MB é
      // do serviço, que devolve a mensagem em português.
      limits: { fileSize: 16 * 1024 * 1024 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: 'Importa um CSV de tarefas numa página nova (Administrador)' })
  @ApiResponse({ status: 201, description: 'Resumo da importação.' })
  @ApiResponse({ status: 400, description: 'CSV inválido ou acima do limite.' })
  @ApiResponse({ status: 403, description: 'Somente o Administrador.' })
  import(
    @UploadedFile() file: UploadedTaskCsv | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.importer.import(user, file);
  }
}
