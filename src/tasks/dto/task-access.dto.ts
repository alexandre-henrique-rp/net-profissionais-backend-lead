import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

/** Corpo do `POST /tasks/access` — pessoa que passa a ter acesso ao módulo. */
export class GrantTaskAccessDto {
  @ApiProperty({
    example: '33333333-3333-4333-8333-333333333333',
    description: 'Usuário ativo da corporação.',
  })
  @IsUUID('4')
  user_id!: string;
}
