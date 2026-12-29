import { BusinessException } from './errors/business.exception.js';

/** Tamanho máximo permitido para foto de perfil (2 MB). */
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

/** Tipos de imagem aceitos para foto de perfil. */
export const ALLOWED_AVATAR_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

/** Formato mínimo de arquivo enviado via Multer (`FileInterceptor`). */
export interface UploadedAvatarFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/**
 * Monta a URL relativa do avatar do usuário com cache-busting baseado em
 * `avatarUpdatedAt`. Devolve `null` quando o usuário ainda não tem foto.
 */
export function buildUserAvatarUrl(
  userId: string,
  avatarUpdatedAt: Date | null | undefined,
): string | null {
  if (!avatarUpdatedAt) return null;

  return `/users/${userId}/avatar?v=${avatarUpdatedAt.getTime()}`;
}

/** Detecta o MIME real pelos magic bytes do arquivo (defesa contra spoofing). */
export function detectImageMimeFromBytes(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

/** Valida presença, tamanho, MIME declarado e assinatura binária da foto de perfil. */
export function validateAvatarFile(
  file: UploadedAvatarFile | undefined,
): { mimeType: string; sizeBytes: number; content: Buffer } {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new BusinessException(
      400,
      'INVALID_AVATAR',
      'Selecione uma imagem PNG, JPEG ou WebP para o perfil.',
    );
  }

  if (file.size > MAX_AVATAR_BYTES || file.buffer.length > MAX_AVATAR_BYTES) {
    throw new BusinessException(
      422,
      'AVATAR_TOO_LARGE',
      'A foto de perfil pode ter no máximo 2 MB.',
    );
  }

  const declaredMime = file.mimetype?.split(';')[0].trim().toLowerCase();
  const detectedMime = detectImageMimeFromBytes(file.buffer);

  if (
    !declaredMime ||
    !ALLOWED_AVATAR_MIMES.has(declaredMime) ||
    !detectedMime ||
    !ALLOWED_AVATAR_MIMES.has(detectedMime)
  ) {
    throw new BusinessException(
      422,
      'INVALID_AVATAR',
      'Envie uma imagem válida nos formatos PNG, JPEG ou WebP.',
    );
  }

  return {
    mimeType: detectedMime,
    sizeBytes: file.buffer.length,
    content: file.buffer,
  };
}
