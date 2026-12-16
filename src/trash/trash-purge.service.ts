import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

/** Prazo de retenção do item excluído antes de apagar de vez. */
export const TRASH_RETENTION_DAYS = 30;

/** O que a limpeza apagou, por tabela. */
export interface TrashPurgeResult {
  tarefas: number;
  colunas: number;
  paginas: number;
  eventos: number;
}

/**
 * Limpeza do que foi excluído há mais de 30 dias.
 *
 * A exclusão é lógica para o "Desfazer" funcionar; sem esta varredura, o banco
 * guardaria para sempre comentário, anexo e dado pessoal de item que a pessoa
 * já apagou. A ordem importa: a coluna tem `Restrict` para tarefa, então a
 * tarefa sai antes da coluna, e a coluna antes da página.
 *
 * `scan()` é testável sem Redis — o job só chama este método.
 */
@Injectable()
export class TrashPurgeService {
  private readonly logger = new Logger(TrashPurgeService.name);

  constructor(private readonly prisma: PrismaService) {}

  async scan(agora: Date = new Date()): Promise<TrashPurgeResult> {
    const limite = new Date(
      agora.getTime() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    );
    const velho = { lt: limite };

    // Tarefa apagada por conta própria, ou que ficou órfã de coluna/página
    // que também já passou do prazo.
    const tarefas = await this.prisma.task.deleteMany({
      where: {
        OR: [
          { deletedAt: velho },
          { column: { deletedAt: velho } },
          { page: { deletedAt: velho } },
        ],
      },
    });

    const colunas = await this.prisma.taskColumn.deleteMany({
      where: {
        OR: [{ deletedAt: velho }, { page: { deletedAt: velho } }],
      },
    });

    const paginas = await this.prisma.taskPage.deleteMany({
      where: { deletedAt: velho },
    });

    const eventos = await this.prisma.agendaEvent.deleteMany({
      where: { deletedAt: velho },
    });

    const resultado: TrashPurgeResult = {
      tarefas: tarefas.count,
      colunas: colunas.count,
      paginas: paginas.count,
      eventos: eventos.count,
    };

    const total =
      resultado.tarefas +
      resultado.colunas +
      resultado.paginas +
      resultado.eventos;

    if (total > 0) {
      this.logger.log(
        `Limpeza da lixeira: ${resultado.tarefas} tarefa(s), ${resultado.colunas} coluna(s), ${resultado.paginas} página(s) e ${resultado.eventos} evento(s) apagados de vez.`,
      );
    }

    return resultado;
  }
}
