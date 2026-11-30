import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

/**
 * Corpo do `DELETE /users/:id` — exclusão definitiva do colaborador.
 *
 * O `reassign_to_user_id` é **obrigatório** quando o colaborador tem lead
 * atribuído (o `422 SUBSTITUTE_REQUIRED` cobre o esquecimento) e **opcional**
 * quando não tem — nesse caso o corpo pode nem vir.
 */
export class DeleteUserDto {
  @ApiPropertyOptional({
    description:
      'Quem assume os leads do colaborador excluído. Obrigatório se houver lead atribuído.',
  })
  @IsOptional()
  @IsUUID()
  reassign_to_user_id?: string;
}
