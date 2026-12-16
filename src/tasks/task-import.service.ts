import { Injectable, Optional } from '@nestjs/common';
import { parse } from 'csv-parse/sync';
import type { AuthUser } from '../common/auth/auth.types.js';
import { BusinessException } from '../common/errors/business.exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeEventsService } from '../realtime/realtime-events.service.js';
import { TASK_ERROR_CODES } from './task-errors.js';

/** Tamanho máximo do CSV de importação (5 MB). */
export const MAX_TASK_IMPORT_BYTES = 5 * 1024 * 1024;

/**
 * Limite de linhas de tarefa por importação. É o que mantém a transação
 * previsível: 5000 tarefas com comentários cabem numa subida só.
 */
export const MAX_TASK_IMPORT_ROWS = 5000;

/** Colunas que o export precisa trazer para a importação fazer sentido. */
const COLUNAS_OBRIGATORIAS = ['Project', 'Tasklist', 'Task'] as const;

/** Nome da coluna de concluído, criada no fim do quadro (igual às páginas novas). */
const COLUNA_CONCLUIDO = 'Concluído';

/** Nome da página quando nenhuma linha traz `Project`. */
const PADRAO_PAGINA = 'Importação de tarefas';

/** `Status` que cai na coluna de concluído (o export usa "Completed"). */
const STATUS_CONCLUIDO = 'completed';

/** Formato de data do sistema antigo: `MM/DD/YYYY HH:mm`, horário de Brasília. */
const RE_DATA = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/;

/** Formato mínimo do arquivo recebido via Multer (`FileInterceptor`). */
export interface UploadedTaskCsv {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/** Linha deixada de fora da importação, com o motivo e o número no arquivo. */
export interface TaskImportSkipped {
  line: number;
  reason: string;
}

/** Resumo devolvido ao cliente depois da importação. */
export interface TaskImportSummary {
  page_id: string;
  page_name: string;
  columns: number;
  tasks: number;
  subtasks: number;
  comments: number;
  skipped: TaskImportSkipped[];
}

/** Uma linha do CSV já com o cabeçalho aplicado. */
interface LinhaCsv {
  line: number;
  valores: Record<string, string>;
}

/** O que a transação vai gravar, já resolvido (dono, colunas, e-mails casados). */
interface PlanoImportacao {
  pageName: string;
  colunas: string[];
  tarefas: {
    line: number;
    title: string;
    column: string;
    createdAt: Date;
    completedAt: Date | null;
    dueAt: Date | null;
    completed: boolean;
    assigneeId: string;
    participantIds: string[];
    subtasks: string[];
    comments: string[];
  }[];
  skipped: TaskImportSkipped[];
}

/**
 * `POST /tasks/import` — cria uma página de tarefas a partir do CSV exportado
 * do sistema antigo do cliente.
 *
 * O mapeamento é direto: `Project` vira a página, cada `Tasklist` vira uma
 * coluna na ordem do arquivo, cada linha vira uma tarefa com as datas
 * originais, `Checklist` vira subtarefas e as linhas de `Comments` viram
 * comentários. E-mail de `Assigned To`/`Followers` casa com usuário ativo do
 * tenant; o que não casa é ignorado e a tarefa fica com quem importou.
 */
@Injectable()
export class TaskImportService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly realtime?: RealtimeEventsService,
  ) {}

  async import(
    user: AuthUser,
    file: UploadedTaskCsv | undefined,
  ): Promise<TaskImportSummary> {
    this.assertAdmin(user);

    if (!file || !file.buffer || file.size <= 0) {
      throw new BusinessException(
        400,
        TASK_ERROR_CODES.importInvalidCsv,
        'Selecione um arquivo CSV válido para importar.',
      );
    }

    if (file.size > MAX_TASK_IMPORT_BYTES) {
      throw new BusinessException(
        400,
        TASK_ERROR_CODES.importTooLarge,
        'O arquivo excede o limite de 5 MB.',
      );
    }

    if (!file.originalname.toLowerCase().endsWith('.csv')) {
      throw new BusinessException(
        400,
        TASK_ERROR_CODES.importInvalidCsv,
        'Envie um arquivo com extensão .csv.',
      );
    }

    const { header, dados } = this.parsear(file.buffer);
    const faltantes = COLUNAS_OBRIGATORIAS.filter(
      (coluna) => !header.includes(coluna),
    );

    if (faltantes.length > 0) {
      throw new BusinessException(
        400,
        TASK_ERROR_CODES.importInvalidCsv,
        `Coluna obrigatória ausente no CSV: ${faltantes.join(', ')}.`,
        { missing: faltantes },
      );
    }

    if (dados.length === 0) {
      throw new BusinessException(
        400,
        TASK_ERROR_CODES.importInvalidCsv,
        'O CSV não tem nenhuma linha de tarefa.',
      );
    }

    if (dados.length > MAX_TASK_IMPORT_ROWS) {
      throw new BusinessException(
        400,
        TASK_ERROR_CODES.importTooLarge,
        `O CSV tem ${dados.length} linhas; o limite é ${MAX_TASK_IMPORT_ROWS}.`,
      );
    }

    const emails = [...new Set(dados.flatMap((linha) => [
      ...parseEmails(linha.valores["Assigned To"]),
      ...parseEmails(linha.valores.Followers),
    ]))];

    const pessoas = await this.prisma.user.findMany({
      where: {
        tenantId: user.tenantId,
        status: 'ACTIVE',
        OR: [
          { id: user.userId },
          ...(emails.length > 0
            ? [{ email: { in: emails, mode: 'insensitive' as const } }]
            : []),
        ],
      },
      select: { id: true, email: true, name: true },
    });

    const porEmail = new Map(
      pessoas.map((pessoa) => [pessoa.email.toLowerCase(), pessoa.id]),
    );
    const plano = this.montarPlano(dados, porEmail, user.userId);

    return this.gravar(user, plano);
  }

  /** Lê o CSV e devolve o cabeçalho e as linhas com o número original. */
  private parsear(buffer: Buffer): { header: string[]; dados: LinhaCsv[] } {
    const texto = buffer.toString('utf8');
    const primeira = texto.split(/\r?\n/).find((linha) => linha.trim() !== '');

    if (!primeira) {
      throw new BusinessException(
        400,
        TASK_ERROR_CODES.importInvalidCsv,
        'O arquivo está vazio.',
      );
    }

    let registros: { record: string[]; info: { lines: number } }[];

    try {
      // `info: true` troca cada registro por `{ record, info }` na runtime, mas
      // as overloads do pacote só anunciam `string[][]` — daí o cast.
      registros = parse(buffer, {
        bom: true,
        delimiter: detectarDelimiter(primeira),
        columns: false,
        skip_empty_lines: true,
        trim: true,
        info: true,
      }) as unknown as { record: string[]; info: { lines: number } }[];
    } catch (erro) {
      const linha = (erro as { lines?: number }).lines;

      throw new BusinessException(
        400,
        TASK_ERROR_CODES.importInvalidCsv,
        linha
          ? `CSV inválido na linha ${linha}: confira as aspas e os separadores.`
          : 'Não consegui ler o arquivo como CSV.',
      );
    }

    if (registros.length === 0) {
      throw new BusinessException(
        400,
        TASK_ERROR_CODES.importInvalidCsv,
        'O arquivo está vazio.',
      );
    }

    const header = registros[0].record;
    const dados = registros.slice(1).map((registro) => ({
      line: registro.info.lines,
      valores: Object.fromEntries(
        header.map((coluna, indice) => [coluna, registro.record[indice] ?? '']),
      ),
    }));

    return { header, dados };
  }

  /**
   * Transforma as linhas em tarefas prontas para gravar: colunas na ordem de
   * aparição, datas no formato do sistema antigo, e-mails casados e os textos
   * de subtarefa/comentário separados por linha.
   */
  private montarPlano(
    dados: LinhaCsv[],
    porEmail: Map<string, string>,
    importadorId: string,
  ): PlanoImportacao {
    const colunas: string[] = [];
    const tarefas: PlanoImportacao["tarefas"] = [];
    const skipped: TaskImportSkipped[] = [];
    const dataImportacao = new Date();

    let pageName = '';

    for (const linha of dados) {
      const { valores } = linha;
      const title = (valores.Task ?? '').trim();
      const lista = (valores.Tasklist ?? '').trim();

      if (title === 'Task' && lista === 'Tasklist') {
        skipped.push({ line: linha.line, reason: 'cabeçalho repetido' });
        continue;
      }

      if (!title) {
        skipped.push({ line: linha.line, reason: 'sem título' });
        continue;
      }

      if (!lista) {
        skipped.push({ line: linha.line, reason: 'sem lista de tarefas' });
        continue;
      }

      if (!pageName) {
        pageName = (valores.Project ?? '').trim();
      }

      if (!colunas.includes(lista)) {
        colunas.push(lista);
      }

      const createdAt =
        parseDataCsv(valores["Creation Date"]) ?? dataImportacao;
      const completed = (valores.Status ?? '').trim().toLowerCase() === STATUS_CONCLUIDO;

      const candidatos = [
        ...parseEmails(valores["Assigned To"]),
        ...parseEmails(valores.Followers),
      ]
        .map((email) => porEmail.get(email))
        .filter((id): id is string => Boolean(id));
      const unicos = [...new Set(candidatos)];
      const assigneeId = unicos[0] ?? importadorId;

      tarefas.push({
        line: linha.line,
        title: title.slice(0, 300),
        column: completed ? COLUNA_CONCLUIDO : lista,
        createdAt,
        completedAt: completed ? parseDataCsv(valores["Completion Date"]) : null,
        dueAt: parseDataCsv(valores["Due Date"]),
        completed,
        assigneeId,
        participantIds: unicos.filter((id) => id !== assigneeId),
        subtasks: separarLinhas(valores.Checklist),
        comments: separarLinhas(valores.Comments),
      });
    }

    // A coluna de concluído existe mesmo vazia: é o destino das tarefas com
    // `Status Completed` e o que faz o quadro contar as feitas.
    if (!colunas.includes(COLUNA_CONCLUIDO)) {
      colunas.push(COLUNA_CONCLUIDO);
    }

    if (tarefas.length === 0) {
      throw new BusinessException(
        400,
        TASK_ERROR_CODES.importInvalidCsv,
        'O CSV não tem nenhuma linha válida para importar.',
      );
    }

    return {
      pageName: pageName || PADRAO_PAGINA,
      colunas,
      tarefas,
      skipped,
    };
  }

  /** Grava página, colunas, tarefas, subtarefas e comentários numa transação. */
  private async gravar(
    user: AuthUser,
    plano: PlanoImportacao,
  ): Promise<TaskImportSummary> {
    const { _max } = await this.prisma.taskPage.aggregate({
      where: { tenantId: user.tenantId, deletedAt: null },
      _max: { position: true },
    });

    const autor = await this.prisma.user.findUnique({
      where: { id: user.userId },
      select: { name: true },
    });

    const resultado = await this.prisma.$transaction(async (tx) => {
      const pagina = await tx.taskPage.create({
        data: {
          tenantId: user.tenantId,
          name: plano.pageName,
          position: (_max.position ?? -1) + 1,
          createdById: user.userId,
        },
        select: { id: true },
      });

      await tx.taskPageMember.create({
        data: { pageId: pagina.id, userId: user.userId },
      });

      const colunaIdPorNome = new Map<string, string>();

      for (const [indice, nome] of plano.colunas.entries()) {
        const coluna = await tx.taskColumn.create({
          data: {
            pageId: pagina.id,
            name: nome,
            position: indice,
            isDone: nome === COLUNA_CONCLUIDO,
          },
          select: { id: true },
        });

        colunaIdPorNome.set(nome, coluna.id);
      }

      const posicaoPorColuna = new Map<string, number>();
      let subtasks = 0;
      let comments = 0;

      for (const tarefa of plano.tarefas) {
        const position = posicaoPorColuna.get(tarefa.column) ?? 0;
        posicaoPorColuna.set(tarefa.column, position + 1);

        const criada = await tx.task.create({
          data: {
            tenantId: user.tenantId,
            pageId: pagina.id,
            columnId: colunaIdPorNome.get(tarefa.column)!,
            title: tarefa.title,
            position,
            dueAt: tarefa.dueAt,
            assigneeId: tarefa.assigneeId,
            createdById: user.userId,
            completedAt: tarefa.completedAt,
            createdAt: tarefa.createdAt,
          },
          select: { id: true },
        });

        if (tarefa.participantIds.length > 0) {
          await tx.taskParticipant.createMany({
            data: tarefa.participantIds.map((userId) => ({
              taskId: criada.id,
              userId,
            })),
            skipDuplicates: true,
          });
        }

        for (const [indice, titulo] of tarefa.subtasks.entries()) {
          await tx.taskSubtask.create({
            data: {
              taskId: criada.id,
              title: titulo.slice(0, 200),
              position: indice,
            },
          });
          subtasks += 1;
        }

        for (const conteudo of tarefa.comments) {
          await tx.taskComment.create({
            data: {
              taskId: criada.id,
              userId: user.userId,
              authorName: autor?.name ?? 'Importação',
              content: conteudo.slice(0, 1000),
              createdAt: tarefa.createdAt,
            },
          });
          comments += 1;
        }
      }

      return { pageId: pagina.id, tasks: plano.tarefas.length, subtasks, comments };
    });

    this.realtime?.emit({
      tenantId: user.tenantId,
      type: 'tasks.changed',
      payload: {
        scope: 'pages',
        action: 'created',
        page_id: resultado.pageId,
      },
    });

    return {
      page_id: resultado.pageId,
      page_name: plano.pageName,
      columns: plano.colunas.length,
      tasks: resultado.tasks,
      subtasks: resultado.subtasks,
      comments: resultado.comments,
      skipped: plano.skipped,
    };
  }

  private assertAdmin(user: AuthUser): void {
    if (user.operationalRole === 'ADMIN') {
      return;
    }

    throw new BusinessException(
      403,
      TASK_ERROR_CODES.forbidden,
      'Somente o Administrador importa tarefas.',
    );
  }
}

/**
 * Escolhe o separador contando ocorrências fora de aspas na primeira linha.
 * O `delimiter_auto` do `csv-parse` se atrapalha com o export real do cliente,
 * então a detecção é nossa — `,` vence empate, que é o formato do arquivo.
 */
function detectarDelimiter(primeiraLinha: string): string {
  return contarForaDeAspas(primeiraLinha, ';') >
    contarForaDeAspas(primeiraLinha, ',')
    ? ';'
    : ',';
}

function contarForaDeAspas(texto: string, alvo: string): number {
  let dentroDeAspas = false;
  let total = 0;

  for (const caractere of texto) {
    if (caractere === '"') {
      dentroDeAspas = !dentroDeAspas;
    } else if (caractere === alvo && !dentroDeAspas) {
      total += 1;
    }
  }

  return total;
}

/** `MM/DD/YYYY HH:mm` do export antigo → instante em Brasília (`-03:00`). */
function parseDataCsv(valor: string | undefined): Date | null {
  const bruto = (valor ?? '').trim();

  if (!bruto) return null;

  const [, mes, dia, ano, hora = '00', minuto = '00'] =
    RE_DATA.exec(bruto) ?? [];

  if (!mes) return null;

  const data = new Date(`${ano}-${mes}-${dia}T${hora}:${minuto}:00-03:00`);

  return Number.isNaN(data.getTime()) ? null : data;
}

/** `a@x.com, b@x.com` → lista de e-mails em minúsculas, sem vazios. */
function parseEmails(valor: string | undefined): string[] {
  return (valor ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Campo multilinha do export (`Checklist` e `Comments`): cada linha vira um
 * item, com o marcador `# ` removido.
 */
function separarLinhas(valor: string | undefined): string[] {
  return (valor ?? '')
    .split('\n')
    .map((linha) => linha.replace(/^#\s*/, '').trim())
    .filter(Boolean);
}
