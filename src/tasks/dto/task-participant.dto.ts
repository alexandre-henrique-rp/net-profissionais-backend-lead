import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

/** Corpo do `POST /tasks/:id/participants` — pessoa envolvida na tarefa. */
export class AddTaskParticipantDto {
  @ApiProperty({
    example: '33333333-3333-4333-8333-333333333333',
    description: 'Membro da página (usuário ativo da corporação).',
  })
  @IsUUID('4')
  user_id!: string;
}
