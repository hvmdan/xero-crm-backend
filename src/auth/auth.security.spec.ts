import { Test } from '@nestjs/testing';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { authenticator } from 'otplib';
import { AuthService } from './auth.service';
import { PrismaService } from '@/prisma/prisma.service';
import { EmailService } from '@/email/email.service';
import { AuditService } from '@/audit-logs/audit.service';

/**
 * Regression tests for P0/P1 authentication hardening:
 * tenant ambiguity, lockout recovery, one-time recovery codes, refresh reuse
 * detection, logout revocation and email-verification signalling.
 */
describe('AuthService security hardening', () => {
  let service: AuthService;
  const passwordHash = bcrypt.hashSync('Str0ngPass!', 4);
  const baseUser = {
    id: 'u1',
    tenantId: 't1',
    email: 'a@b.com',
    passwordHash,
    firstName: 'A',
    lastName: 'B',
    phone: null,
    avatarUrl: null,
    status: 'ACTIVE',
    emailVerifiedAt: new Date(),
    twoFactorEnabled: false,
    twoFactorSecret: null,
    failedLoginAttempts: 0,
    lockedUntil: null,
    createdAt: new Date(),
    tenant: { status: 'ACTIVE' },
  };

  const prisma = {
    user: {
      findFirst: jest.fn(),
      findFirstOrThrow: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
    },
    tenant: { findFirst: jest.fn(), create: jest.fn() },
    permission: { upsert: jest.fn() },
    role: { create: jest.fn() },
    emailVerificationToken: { create: jest.fn(), findUnique: jest.fn() },
    passwordResetToken: { create: jest.fn() },
    refreshToken: {
      create: jest.fn().mockResolvedValue({ id: 'r1' }),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findFirst: jest.fn(),
      findUnique: jest.fn().mockResolvedValue({ id: 'r2' }),
    },
    session: {
      create: jest.fn().mockResolvedValue({ id: 's1', expiresAt: new Date(Date.now() + 86400000) }),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    twoFactorRecoveryCode: {
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn().mockResolvedValue({ count: 8 }),
      createMany: jest.fn().mockResolvedValue({ count: 8 }),
    },
    $transaction: jest.fn(async (arg: unknown) =>
      typeof arg === 'function'
        ? (arg as (tx: unknown) => Promise<unknown>)(prisma)
        : Promise.all(arg as Promise<unknown>[]),
    ),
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
        'app.name': 'CRM',
      };
      return values[key];
    }),
  };
  const jwt = {
    sign: jest.fn().mockReturnValue('signed-token'),
    verify: jest.fn(),
  };
  const email = { enqueue: jest.fn().mockResolvedValue({ id: 'm1' }) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.user.count.mockResolvedValue(0);
    prisma.user.findFirst.mockResolvedValue({ ...baseUser });
    prisma.twoFactorRecoveryCode.findFirst.mockResolvedValue({ id: 'rc1' });
    prisma.twoFactorRecoveryCode.updateMany.mockResolvedValue({ count: 1 });
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwt },
        { provide: ConfigService, useValue: config },
        { provide: EmailService, useValue: email },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();
    service = module.get(AuthService);
  });

  it('rejects login when the tenant is suspended', async () => {
    prisma.user.findFirst.mockResolvedValue({
      ...baseUser,
      tenant: { status: 'SUSPENDED' },
    });
    await expect(
      service.login({ email: 'a@b.com', password: 'Str0ngPass!' }),
    ).rejects.toThrow(/tenant is not active/i);
  });

  it('counts a failed second factor toward the account lockout', async () => {
    prisma.user.findFirst.mockResolvedValue({
      ...baseUser,
      twoFactorEnabled: true,
      twoFactorSecret: 'JBSWY3DPEHPK3PXP',
    });
    const verify = jest.spyOn(authenticator, 'verify').mockReturnValue(false);
    await expect(
      service.login({ email: 'a@b.com', password: 'Str0ngPass!', totpCode: '000000' }),
    ).rejects.toThrow(UnauthorizedException);
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ failedLoginAttempts: 1 }),
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'LOGIN_FAILED',
        changes: { reason: 'invalid-second-factor' },
      }),
    );
    verify.mockRestore();
  });

  it('refuses to replace the secret of an already enabled 2FA setup', async () => {
    prisma.user.findFirst.mockResolvedValue({ ...baseUser, twoFactorEnabled: true });
    await expect(service.enableTwoFactor('t1', 'u1')).rejects.toThrow(
      /already enabled/i,
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('requires tenantSlug when the same email exists in multiple tenants', async () => {
    prisma.user.count.mockResolvedValue(2);
    await expect(service.login({ email: 'a@b.com', password: 'Str0ngPass!' })).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('self-heals an expired lockout instead of locking the account forever', async () => {
    prisma.user.findFirst.mockResolvedValueOnce({
      ...baseUser,
      failedLoginAttempts: 5,
      lockedUntil: new Date(Date.now() - 60_000),
    });
    // issueTokens re-reads the user.
    prisma.user.findFirst.mockResolvedValueOnce({ ...baseUser });
    await service.login({ email: 'a@b.com', password: 'Str0ngPass!' });
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ lockedUntil: null, failedLoginAttempts: 0 }),
      }),
    );
  });

  it('consumes a recovery code exactly once', async () => {
    const twoFactorUser = { ...baseUser, twoFactorEnabled: true, twoFactorSecret: null };
    prisma.user.findFirst.mockResolvedValue({ ...twoFactorUser });
    const code = 'ABCDE-FGHIJ-KLMNO-PQRST';

    await service.login({ email: 'a@b.com', password: 'Str0ngPass!', recoveryCode: code });
    expect(prisma.twoFactorRecoveryCode.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ usedAt: expect.any(Date) }) }),
    );

    prisma.twoFactorRecoveryCode.findFirst.mockResolvedValue(null);
    await expect(
      service.login({ email: 'a@b.com', password: 'Str0ngPass!', recoveryCode: code }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('revokes the whole token family when a rotated refresh token is replayed', async () => {
    jwt.verify.mockReturnValue({ sub: 'u1', tid: 't1', type: 'refresh', jti: 'r1' });
    prisma.refreshToken.findFirst.mockResolvedValue({
      id: 'r1',
      revokedAt: new Date(),
      replacedById: 'r2',
      expiresAt: new Date(Date.now() + 86400000),
    });

    await expect(service.refresh({ refreshToken: 'old-token' })).rejects.toThrow(
      /reuse detected/i,
    );
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ tenantId: 't1', userId: 'u1' }) }),
    );
    expect(prisma.session.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ tenantId: 't1', userId: 'u1' }) }),
    );
  });

  it('revokes the current session on logout even without a refresh token', async () => {
    await service.logout('t1', 'u1', 's1');
    expect(prisma.session.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 's1', tenantId: 't1', userId: 'u1' }),
        data: expect.objectContaining({ revokedAt: expect.any(Date) }),
      }),
    );
    expect(jwt.verify).not.toHaveBeenCalled();
  });

  it('reports emailVerified=false for an unverified account', async () => {
    prisma.user.findFirst.mockResolvedValue({ ...baseUser, emailVerifiedAt: null });
    const result = await service.login({ email: 'a@b.com', password: 'Str0ngPass!' }) as {
      emailVerified: boolean;
    };
    expect(result.emailVerified).toBe(false);
  });
});
