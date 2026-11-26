import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { promises as fs } from 'fs';
import * as path from 'path';

export interface StorageSaveResult {
  storageKey: string;
  size: number;
  checksum: string;
}

/**
 * Storage abstraction. Adding S3-compatible storage later only requires a new
 * implementation of this interface and swapping the provider binding.
 */
export interface StorageProvider {
  save(tenantId: string, file: Express.Multer.File): Promise<StorageSaveResult>;
  read(storageKey: string): Promise<Buffer>;
  delete(storageKey: string): Promise<void>;
}

@Injectable()
export class LocalStorageProvider implements StorageProvider {
  constructor(private readonly config: ConfigService) {}

  private root(): string {
    return path.resolve(this.config.get<string>('storage.localPath') ?? './storage/uploads');
  }

  private resolveSafe(storageKey: string): string {
    const full = path.resolve(this.root(), storageKey);
    if (!full.startsWith(this.root() + path.sep)) {
      throw new Error('Invalid storage key.');
    }
    return full;
  }

  async save(tenantId: string, file: Express.Multer.File): Promise<StorageSaveResult> {
    const { createHash } = await import('crypto');
    const checksum = createHash('sha256').update(file.buffer).digest('hex');
    const extension = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 10);
    const storageKey = path.join(tenantId, `${Date.now()}-${checksum.slice(0, 12)}${extension}`);
    const destination = this.resolveSafe(storageKey);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, file.buffer);
    return { storageKey, size: file.size, checksum };
  }

  async read(storageKey: string): Promise<Buffer> {
    return fs.readFile(this.resolveSafe(storageKey));
  }

  async delete(storageKey: string): Promise<void> {
    await fs.unlink(this.resolveSafe(storageKey)).catch((error: Error) => {
      // Metadata is already gone; log the orphan so reconciliation can find it.
      new Logger(LocalStorageProvider.name).warn(`Could not remove file blob ${storageKey}: ${error.message}`);
    });
  }
}

export const STORAGE_PROVIDER = 'STORAGE_PROVIDER';
