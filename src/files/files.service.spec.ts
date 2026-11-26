import { Test } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { STORAGE_PROVIDER } from './storage.provider';
import { FilesService } from './files.service';

describe('FilesService storage consistency', () => {
  let service: FilesService;
  const prisma = {
    customer: { findFirst: jest.fn() },
    contact: { findFirst: jest.fn() },
    lead: { findFirst: jest.fn() },
    deal: { findFirst: jest.fn() },
    document: {
      create: jest.fn(),
      findFirst: jest.fn(),
      delete: jest.fn(),
    },
  };
  const storage = {
    save: jest.fn(),
    read: jest.fn(),
    delete: jest.fn(),
  };
  const config = {
    get: jest.fn((key: string) => {
      if (key === 'storage.maxFileSize') return 10 * 1024 * 1024;
      if (key === 'storage.driver') return 'local';
      return undefined;
    }),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.customer.findFirst.mockResolvedValue({ id: 'c1' });
    storage.save.mockResolvedValue({
      storageKey: 't1/file.pdf',
      size: 10,
      checksum: 'abc',
    });
    storage.delete.mockResolvedValue(undefined);
    const module = await Test.createTestingModule({
      providers: [
        FilesService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: config },
        { provide: AuditService, useValue: audit },
        { provide: STORAGE_PROVIDER, useValue: storage },
      ],
    }).compile();
    service = module.get(FilesService);
  });

  const pdf = {
    buffer: Buffer.from('%PDF-1.4\ncontent'),
    mimetype: 'application/pdf',
    originalname: 'report.pdf',
    size: 14,
  } as Express.Multer.File;

  const dto = { entityType: 'customer' as const, entityId: 'c1' };

  it('deletes the stored blob if metadata persistence fails', async () => {
    prisma.document.create.mockRejectedValue(new Error('database down'));
    await expect(service.upload('t1', 'u1', pdf, dto)).rejects.toThrow('database down');
    expect(storage.delete).toHaveBeenCalledWith('t1/file.pdf');
  });

  it('deletes metadata before the blob so a failed delete never breaks a record', async () => {
    prisma.document.findFirst.mockResolvedValue({
      id: 'd1',
      tenantId: 't1',
      storageKey: 't1/file.pdf',
    });
    prisma.document.delete.mockResolvedValue({});
    await service.remove('t1', 'u1', 'd1');
    expect(prisma.document.delete.mock.invocationCallOrder[0]).toBeLessThan(
      storage.delete.mock.invocationCallOrder[0],
    );
  });

  it('does not touch storage for a document owned by another tenant', async () => {
    prisma.document.findFirst.mockResolvedValue(null);
    await expect(service.remove('t2', 'u1', 'd1')).rejects.toThrow(NotFoundException);
    expect(storage.delete).not.toHaveBeenCalled();
  });
});
