import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/** Corpo do `POST /tasks/:id/comments` — comentário novo. */
export class CreateTaskCommentDto {
  @ApiProperty({
    example: 'Cliente pediu para revisar os valores antes de sexta.',
    maxLength: 1000,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  content!: string;
}

/** Corpo do `PATCH /tasks/:id/comments/:commentId` — edição do próprio comentário. */
export class UpdateTaskCommentDto {
  @ApiPropertyOptional({
    example: 'Cliente pediu para revisar os valores até quinta.',
    maxLength: 1000,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  content?: string;
}
