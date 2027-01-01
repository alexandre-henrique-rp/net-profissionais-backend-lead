import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateAgendaCommentDto,
  CreateAgendaSubtaskDto,
  UpdateAgendaCommentDto,
  UpdateAgendaSubtaskDto,
} from './agenda-event-extras.dto.js';

describe('AgendaEventExtrasDto', () => {
  it('valida título obrigatório e limite de 200 caracteres na criação de subtarefa', async () => {
    const valida = plainToInstance(CreateAgendaSubtaskDto, {
      title: '  Enviar proposta comercial  ',
    });
    expect(valida.title).toBe('Enviar proposta comercial');
    expect(await validate(valida)).toEqual([]);

    const vazia = plainToInstance(CreateAgendaSubtaskDto, { title: '   ' });
    expect(await validate(vazia)).toEqual([
      expect.objectContaining({ property: 'title' }),
    ]);

    const longa = plainToInstance(CreateAgendaSubtaskDto, {
      title: 'a'.repeat(201),
    });
    expect(await validate(longa)).toEqual([
      expect.objectContaining({ property: 'title' }),
    ]);
  });

  it('valida atualização parcial de subtarefa', async () => {
    const toggle = plainToInstance(UpdateAgendaSubtaskDto, { completed: true });
    expect(await validate(toggle)).toEqual([]);

    const invalido = plainToInstance(UpdateAgendaSubtaskDto, {
      completed: 'sim',
    });
    expect(await validate(invalido)).toEqual([
      expect.objectContaining({ property: 'completed' }),
    ]);
  });

  it('valida conteúdo obrigatório e máximo de 1000 caracteres em comentário', async () => {
    const valido = plainToInstance(CreateAgendaCommentDto, {
      content: '  Cliente solicitou revisão do prazo. ',
    });
    expect(valido.content).toBe('Cliente solicitou revisão do prazo.');
    expect(await validate(valido)).toEqual([]);

    const vazio = plainToInstance(CreateAgendaCommentDto, { content: '  ' });
    expect(await validate(vazio)).toEqual([
      expect.objectContaining({ property: 'content' }),
    ]);

    const longo = plainToInstance(CreateAgendaCommentDto, {
      content: 'c'.repeat(1001),
    });
    expect(await validate(longo)).toEqual([
      expect.objectContaining({ property: 'content' }),
    ]);
  });

  it('valida edição de comentário com o mesmo contrato da criação', async () => {
    const valido = plainToInstance(UpdateAgendaCommentDto, {
      content: '  Texto corrigido. ',
    });
    expect(valido.content).toBe('Texto corrigido.');
    expect(await validate(valido)).toEqual([]);

    const vazio = plainToInstance(UpdateAgendaCommentDto, { content: '  ' });
    expect(await validate(vazio)).toEqual([
      expect.objectContaining({ property: 'content' }),
    ]);

    const longo = plainToInstance(UpdateAgendaCommentDto, {
      content: 'c'.repeat(1001),
    });
    expect(await validate(longo)).toEqual([
      expect.objectContaining({ property: 'content' }),
    ]);
  });
});
