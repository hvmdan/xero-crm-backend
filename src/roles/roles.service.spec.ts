import { Test } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { RolesService } from './roles.service';

describe('RolesService (privilege escalation)', () => {
  let service: RolesService;
  const prisma = {
    role: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      findFirst: jest.fn().mockResolvedValue({ id: 'role1', name: 'MANAGER', isSystem: false }),
      create: jest.fn().mockResolvedValue({ id: 'newRole' }),
      update: jest.fn().mockResolvedValue({ id: 'role1' }),
      delete: jest.fn(),
    },
    permission: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    user: { count: jest.fn().mockResolvedValue(0) },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        RolesService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();
    service = module.get(RolesService);
  });

  it('prevents a non-admin from creating a role named ADMIN', async () => {
    await expect(
      service.create('t1', 'u1', ['MANAGER'], ['roles:write'], {
        name: 'admin',
        description: 'escalation',
      } as never),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.role.create).not.toHaveBeenCalled();
  });

  it('prevents a non-admin from renaming a role to SUPER_ADMIN', async () => {
    await expect(
      service.update('t1', 'u1', ['MANAGER'], ['roles:write'], 'role1', {
        name: 'super_admin',
      } as never),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents granting a permission the caller does not hold', async () => {
    prisma.role.findFirst.mockResolvedValueOnce(null);
    prisma.permission.findMany.mockResolvedValueOnce([{ name: 'users:write' }]);
    await expect(
      service.create('t1', 'u1', ['MANAGER'], ['roles:write'], {
        name: 'EDITOR',
        permissionIds: ['perm-users-write'],
      } as never),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows an administrator to create a privileged role', async () => {
    prisma.role.findFirst.mockResolvedValueOnce(null);
    prisma.permission.findMany.mockResolvedValueOnce([{ name: 'users:write' }]);
    await expect(
      service.create('t1', 'u1', ['ADMIN'], ['roles:write'], {
        name: 'ADMIN',
        permissionIds: ['perm-users-write'],
      } as never),
    ).resolves.toEqual({ id: 'newRole' });
  });
});
