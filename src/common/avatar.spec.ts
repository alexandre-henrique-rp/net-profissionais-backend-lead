import {
  buildUserAvatarUrl,
  detectImageMimeFromBytes,
  validateAvatarFile,
} from './avatar.js';
import { BusinessException } from './errors/business.exception.js';

const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_HEADER = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);
const WEBP_HEADER = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

describe('avatar helper', () => {
  it('monta URL com cache-busting e retorna null sem avatarUpdatedAt', () => {
    const data = new Date('2026-12-29T10:00:00.000Z');
    expect(buildUserAvatarUrl('user-1', data)).toBe(
      `/users/user-1/avatar?v=${data.getTime()}`,
    );
    expect(buildUserAvatarUrl('user-1', null)).toBeNull();
    expect(buildUserAvatarUrl('user-1', undefined)).toBeNull();
  });

  it('detecta PNG, JPEG e WebP pelos magic bytes', () => {
    expect(detectImageMimeFromBytes(PNG_HEADER)).toBe('image/png');
    expect(detectImageMimeFromBytes(JPEG_HEADER)).toBe('image/jpeg');
    expect(detectImageMimeFromBytes(WEBP_HEADER)).toBe('image/webp');
    expect(detectImageMimeFromBytes(Buffer.from('not an image'))).toBeNull();
  });

  it('valida arquivo válido, aceita imagem acima de 2 MB e recusa tipo inválido ou vazio', () => {
    const valido = validateAvatarFile({
      originalname: 'foto.png',
      mimetype: 'image/png',
      size: PNG_HEADER.length,
      buffer: PNG_HEADER,
    });
    expect(valido.mimeType).toBe('image/png');
    expect(valido.sizeBytes).toBe(PNG_HEADER.length);

    expect(() => validateAvatarFile(undefined)).toThrow(BusinessException);

    expect(() =>
      validateAvatarFile({
        originalname: 'malicioso.png',
        mimetype: 'image/png',
        size: 16,
        buffer: Buffer.from('<html>script</html>'),
      }),
    ).toThrow(BusinessException);

    const grande = validateAvatarFile({
      originalname: 'grande.png',
      mimetype: 'image/png',
      size: 5 * 1024 * 1024,
      buffer: PNG_HEADER,
    });
    expect(grande.mimeType).toBe('image/png');
    expect(grande.sizeBytes).toBe(PNG_HEADER.length);
  });
});
