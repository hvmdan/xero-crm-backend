import { Test } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { AuthService } from './auth.service';
import { PrismaService } from '@/prisma/prisma.service';
import { EmailService } from '@/email/email.service';
import { AuditService } from '@/audit-logs/audit.service';

describe('AuthService', () => {
  let service: AuthService;
  const prisma = {
    user: { findFirst: jest.fn(), findFirstOrThrow: jest.fn(), update: jest.fn(), count: jest.fn().mockResolvedValue(0) },
    twoFactorRecoveryCode: { findFirst: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
    tenant: { findFirst: jest.fn() },
    permission: { upsert: jest.fn() },
    role: { create: jest.fn() },
    emailVerificationToken: { create: jest.fn() },
    passwordResetToken: { create: jest.fn() },
    refreshToken: { create: jest.fn(), update: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn() },
    session: { create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const config = {
    get: jest.fn((key: string) => {
      const values: Record<string, unknown> = {
        'auth.bcryptRounds': 4,
        'auth.accessTtl': '900s',
        'auth.refreshTtl': '7d',
        'auth.accessSecret': 'test-access-secret',
        'auth.refreshSecret': 'test-refresh-secret',
        'app.frontendUrl': 'http://localhost:4200',
      };
      return values[key];
    }),
  };
  const email = { enqueue: jest.fn().mockResolvedValue({ id: 'm1' }) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: { sign: jest.fn().mockReturnValue('token'), verify: jest.fn() } },
        { provide: ConfigService, useValue: config },
        { provide: EmailService, useValue: email },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();
    service = module.get(AuthService);
  });

  it('rejects login for an unknown user', async () => {
    prisma.user.findFirst.mockResolvedValue(null);
    await expect(service.login({ email: 'nobody@example.com', password: 'x' })).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects login when the password does not match', async () => {
    prisma.user.findFirst.mockResolvedValue({
      id: 'u1',
      tenantId: 't1',
      email: 'a@b.com',
      status: 'ACTIVE',
      passwordHash: await bcrypt.hash('Correct123', 4),
      failedLoginAttempts: 0,
      twoFactorEnabled: false,
      tenant: { status: 'ACTIVE' },
    });
    await expect(service.login({ email: 'a@b.com', password: 'Wrong123' })).rejects.toThrow(
      UnauthorizedException,
    );
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ failedLoginAttempts: 1 }) }),
    );
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'LOGIN_FAILED' }));
  });

  it('returns role and permission name strings from profile', async () => {
    prisma.user.findFirst.mockResolvedValue({
      id: 'u1',
      tenantId: 't1',
      email: 'a@b.com',
      roles: [
        {
          id: 'r1',
          name: 'ADMIN',
          permissions: [{ name: 'users:read' }, { name: 'deals:write' }],
        },
      ],
      teamMemberships: [],
    });
    const profile = await service.profile('t1', 'u1');
    expect(profile.roles).toEqual(['ADMIN']);
    expect(profile.permissions).toEqual(['users:read', 'deals:write']);
  });

  it('does not reveal whether an account exists during password reset', async () => {
    prisma.user.findFirst.mockResolvedValue(null);
    const result = await service.forgotPassword({ email: 'nobody@example.com' });
    expect(result.message).toContain('If the account exists');
    expect(email.enqueue).not.toHaveBeenCalled();
  });
});
