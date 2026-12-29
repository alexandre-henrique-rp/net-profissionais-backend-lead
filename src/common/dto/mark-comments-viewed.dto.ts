import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsUUID } from 'class-validator';

/** Corpo compartilhado para registrar leitura em lote de comentários. */
export class MarkCommentsViewedDto {
  @ApiProperty({
    type: [String],
    example: ['11111111-1111-4111-8111-111111111111'],
    description: 'IDs dos comentários exibidos/visualizados pelo usuário.',
  })
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('4', { each: true })
  comment_ids!: string[];
}

/** Item serializado de visualização de um comentário. */
export interface CommentViewItemResponse {
  user_id: string;
  name: string;
  avatar_url: string | null;
  viewed_at: Date;
}
