import { Test } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { PermissionsService } from './permissions.service';

describe('PermissionsService (catalogue integrity)', () => {
  let service: PermissionsService;
  const prisma = {
    permission: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      findFirst: jest.fn(),
      create: jest.fn().mockResolvedValue({ id: 'p1', name: 'deals:write' }),
      delete: jest.fn(),
    },
    role: { count: jest.fn().mockResolvedValue(0) },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const actor = { tenantId: 't1', actorId: 'u1' };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        PermissionsService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();
    service = module.get(PermissionsService);
  });

  it('rejects a wildcard permission name', async () => {
    await expect(
      service.create({ name: '*', resource: '*', action: '*' }, actor),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.permission.create).not.toHaveBeenCalled();
  });

  it('rejects an arbitrary resource wildcard', async () => {
    await expect(
      service.create({ name: 'deals:*', resource: 'deals', action: '*' }, actor),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects names outside the canonical catalogue', async () => {
    await expect(
      service.create({ name: 'deals:approve', resource: 'deals', action: 'approve' }, actor),
    ).rejects.toThrow(BadRequestException);
  });

  it('allows restoring a missing canonical permission', async () => {
    await expect(
      service.create({ name: 'deals:write', resource: 'deals', action: 'write' }, actor),
    ).resolves.toEqual({ id: 'p1', name: 'deals:write' });
  });

  it('refuses to delete a canonical permission', async () => {
    prisma.permission.findUnique.mockResolvedValueOnce({
      id: 'p2',
      name: 'users:write',
      resource: 'users',
      action: 'write',
    });
    await expect(service.remove('p2', actor)).rejects.toThrow(BadRequestException);
    expect(prisma.permission.delete).not.toHaveBeenCalled();
  });
});
