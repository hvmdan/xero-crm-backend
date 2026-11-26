import { readFileSync } from 'fs';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';

describe('multer compatibility (Phase M)', () => {
  it('resolves the patched multer major', () => {
    const manifest = JSON.parse(
      readFileSync(require.resolve('multer/package.json'), 'utf8'),
    ) as { version: string };
    expect(Number(manifest.version.split('.')[0])).toBeGreaterThanOrEqual(2);
  });

  it('builds a Nest FileInterceptor with memoryStorage', () => {
    const interceptor = FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 1024 },
    });
    expect(typeof interceptor).toBe('function');
  });
});
