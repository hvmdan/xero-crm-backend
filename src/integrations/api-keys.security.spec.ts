import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { IntegrationsService } from './integrations.service';

describe('API key scope boundary', () => {
  const prisma = {
    user: { findFirst: jest.fn() },
    apiKey: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn(), findMany: jest.fn(), count: jest.fn() },
    integration: { findMany: jest.fn(), count: jest.fn(), findFirst: jest.fn(), upsert: jest.fn(), update: jest.fn(), delete: jest.fn() },
  };
  const audit = { record: jest.fn() };
  let service: IntegrationsService;

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.apiKey.create.mockResolvedValue({ id: 'k1' });
    prisma.user.findFirst.mockResolvedValue({
      roles: [{ name: 'MANAGER', permissions: [{ name: 'customers:read' }, { name: 'api-keys:write' }] }],
    });
    const module = await Test.createTestingModule({
      providers: [
        IntegrationsService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: { get: jest.fn().mockReturnValue('0'.repeat(64)) } },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();
    service = module.get(IntegrationsService);
  });

  it('allows scopes the actor already holds', async () => {
    await expect(
      service.createApiKey('t1', 'u1', { name: 'Read', scopes: ['customers:read'] }),
    ).resolves.toMatchObject({ id: 'k1' });
  });

  it.each([['*:*'], ['leads:write'], ['*']])('rejects escalated scope %s', async (scope) => {
    await expect(
      service.createApiKey('t1', 'u1', { name: 'Escalate', scopes: [scope] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.apiKey.create).not.toHaveBeenCalled();
  });

  it('scopes revocation to the tenant', async () => {
    prisma.apiKey.findFirst.mockResolvedValue({ id: 'k1' });
    await service.revokeApiKey('t1', 'u1', 'k1');
    expect(prisma.apiKey.update).toHaveBeenCalledWith({
      where: { id: 'k1', tenantId: 't1' },
      data: { status: 'REVOKED' },
    });
  });
});
