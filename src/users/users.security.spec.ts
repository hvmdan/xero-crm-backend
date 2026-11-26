import { Test } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { ConfigService } from '@nestjs/config';
import { EmailService } from '@/email/email.service';
import { UsersService } from './users.service';

describe('UsersService (privileged roles & tenant scoping)', () => {
  let service: UsersService;
  const prisma = {
    user: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'u2',
        tenantId: 't1',
        roles: [{ id: 'r1', name: 'ADMIN' }],
      }),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({ id: 'u2' }),
      count: jest.fn().mockResolvedValue(0),
    },
    role: {
      findMany: jest.fn().mockResolvedValue([{ name: 'ADMIN' }]),
      count: jest.fn().mockResolvedValue(1),
    },
    team: { count: jest.fn().mockResolvedValue(0) },
    department: { findFirst: jest.fn() },
    refreshToken: { updateMany: jest.fn() },
    session: { updateMany: jest.fn() },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const config = { get: jest.fn().mockReturnValue(4) };
  const email = { enqueue: jest.fn().mockResolvedValue({}) };

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.user.findFirst.mockResolvedValue({
      id: 'u2',
      tenantId: 't1',
      roles: [{ id: 'r1', name: 'ADMIN' }],
    });
    prisma.role.findMany.mockResolvedValue([{ name: 'ADMIN' }]);
    const module = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: audit },
        { provide: ConfigService, useValue: config },
        { provide: EmailService, useValue: email },
      ],
    }).compile();
    service = module.get(UsersService);
  });

  it('prevents a non-admin from assigning the ADMIN role', async () => {
    await expect(
      service.assignRoles('t1', 'u1', ['MANAGER'], 'u2', {
        roleIds: ['r1'],
      } as never),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('prevents a non-admin from modifying a user who currently holds ADMIN', async () => {
    await expect(
      service.setStatus('t1', 'u1', ['MANAGER'], 'u2', { status: 'INACTIVE' } as never),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows an administrator to assign the ADMIN role', async () => {
    await expect(
      service.assignRoles('t1', 'u1', ['ADMIN'], 'u2', { roleIds: ['r1'] } as never),
    ).resolves.toEqual({ id: 'u2' });
  });

  it('scopes profile updates to the caller tenant', async () => {
    prisma.user.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.updateProfile('t1', 'u2', { firstName: 'X' }),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});
