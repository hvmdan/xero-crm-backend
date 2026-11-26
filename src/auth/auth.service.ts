import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { authenticator } from 'otplib';
import { PrismaService } from '@/prisma/prisma.service';
import { EmailService } from '@/email/email.service';
import { AuditService } from '@/audit-logs/audit.service';
import { hashToken, randomToken } from '@/common/utils/crypto.util';
import { randomBytes } from 'crypto';
import { slugify } from '@/common/utils/slug.util';
import { buildPaginatedResult, PaginationQueryDto } from '@/common/dto/pagination.dto';
import { PERMISSION_CATALOGUE, LOCK_DURATION_MINUTES, MAX_LOGIN_ATTEMPTS } from './auth.constants';
import {
  ChangePasswordDto,
  DisableTwoFactorDto,
  ForgotPasswordDto,
  LoginDto,
  RefreshDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/auth.dto';

export interface AuthResult {
  user: Record<string, unknown>;
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  /** False until the email verification token is consumed. */
  emailVerified: boolean;
}

const USER_PUBLIC_SELECT = {
  id: true,
  tenantId: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
  avatarUrl: true,
  status: true,
  emailVerifiedAt: true,
  twoFactorEnabled: true,
  lastLoginAt: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly email: EmailService,
    private readonly audit: AuditService,
  ) {}

  private parseTtl(value: string): number {
    const match = /^(\d+)([smhd])$/.exec(value);
    if (!match) return 900;
    const amount = Number(match[1]);
    const factor = { s: 1, m: 60, h: 3600, d: 86400 }[match[2] as 's' | 'm' | 'h' | 'd'];
    return amount * factor;
  }

  /** 80 bits of entropy, displayed as XXXXX-XXXXX-XXXXX-XXXXX. Only the hash is stored. */
  private generateRecoveryCodes(): { plain: string[]; hashes: string[] } {
    const plain = Array.from({ length: 8 }, () => {
      const raw = randomBytes(10).toString('hex').toUpperCase();
      return [raw.slice(0, 5), raw.slice(5, 10), raw.slice(10, 15), raw.slice(15, 20)].join('-');
    });
    return {
      plain,
      hashes: plain.map((code) => hashToken(this.normalizeRecoveryCode(code))),
    };
  }

  private normalizeRecoveryCode(code: string): string {
    return code.replace(/-/g, '').toUpperCase();
  }

  /** Atomically consume a recovery code. Returns false if it is unknown or already used. */
  private async consumeRecoveryCode(tenantId: string, userId: string, code: string): Promise<boolean> {
    const codeHash = hashToken(this.normalizeRecoveryCode(code));
    const record = await this.prisma.twoFactorRecoveryCode.findFirst({
      where: { tenantId, userId, codeHash, usedAt: null },
      select: { id: true },
    });
    if (!record) return false;
    const consumed = await this.prisma.twoFactorRecoveryCode.updateMany({
      where: { id: record.id, tenantId, userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    return consumed.count === 1;
  }

  private async seedPermissions(tx: Prisma.TransactionClient): Promise<string[]> {
    const ids: string[] = [];
    for (const { resource, actions } of PERMISSION_CATALOGUE) {
      for (const action of actions) {
        const name = `${resource}:${action}`;
        const permission = await tx.permission.upsert({
          where: { name },
          update: {},
          create: { name, resource, action, description: `${action} on ${resource}` },
        });
        ids.push(permission.id);
      }
    }
    return ids;
  }

  async register(dto: RegisterDto, ip?: string, userAgent?: string): Promise<AuthResult> {
    const slug = dto.tenantSlug ? slugify(dto.tenantSlug) : slugify(dto.tenantName);
    if (!slug) throw new BadRequestException('Tenant name cannot produce a valid slug.');

    // Domains are deliberately not auto-claimed from the registrant's email:
    // that would squat on shared domains (gmail.com, company mail, etc.) and
    // make subsequent registrations ambiguous.
    const existingTenant = await this.prisma.tenant.findFirst({ where: { slug } });
    if (existingTenant) throw new ConflictException('A tenant with this slug already exists.');

    const passwordHash = await bcrypt.hash(dto.password, this.config.get<number>('auth.bcryptRounds') ?? 12);

    const result = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: dto.tenantName,
          slug,
          status: 'TRIAL',
        },
      });

      const permissionIds = await this.seedPermissions(tx);
      const connectAll = permissionIds.map((id) => ({ id }));

      const adminRole = await tx.role.create({
        data: {
          tenantId: tenant.id,
          name: 'ADMIN',
          description: 'Full unrestricted access',
          isSystem: true,
          permissions: { connect: connectAll },
        },
      });
      await tx.role.create({
        data: {
          tenantId: tenant.id,
          name: 'MANAGER',
          description: 'Team and pipeline management',
          isSystem: true,
          permissions: {
            connect: permissionIds
              .map((id, index) => ({ id, index }))
              .filter(({ index }) => {
                const name = PERMISSION_CATALOGUE.flatMap((c) =>
                  c.actions.map((a) => `${c.resource}:${a}`),
                )[index];
                return !name.startsWith('audit:') && !name.startsWith('roles:');
              })
              .map(({ id }) => ({ id })),
          },
        },
      });
      const viewerRole = await tx.role.create({
        data: {
          tenantId: tenant.id,
          name: 'VIEWER',
          description: 'Read-only access',
          isSystem: true,
          permissions: {
            connect: permissionIds.filter((_id, index) => {
              const names = PERMISSION_CATALOGUE.flatMap((c) => c.actions.map((a) => `${c.resource}:${a}`));
              return names[index].endsWith(':read');
            }).map((id) => ({ id })),
          },
        },
      });
      await tx.role.create({
        data: {
          tenantId: tenant.id,
          name: 'SALES_REP',
          description: 'Sales operations',
          isSystem: true,
          permissions: {
            connect: permissionIds.filter((_id, index) => {
              const names = PERMISSION_CATALOGUE.flatMap((c) => c.actions.map((a) => `${c.resource}:${a}`));
              const name = names[index];
              return ['customers', 'contacts', 'leads', 'deals', 'tasks', 'activities', 'notes']
                .some((r) => name.startsWith(`${r}:`));
            }).map((id) => ({ id })),
          },
        },
      });

      const user = await tx.user.create({
        data: {
          tenantId: tenant.id,
          email: dto.email.toLowerCase(),
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          phone: dto.phone,
          status: 'ACTIVE',
          roles: { connect: [{ id: adminRole.id }, { id: viewerRole.id }] },
        },
        select: USER_PUBLIC_SELECT,
      });

      const verificationToken = randomToken(32);
      await tx.emailVerificationToken.create({
        data: {
          tenantId: tenant.id,
          userId: user.id,
          tokenHash: hashToken(verificationToken),
          expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
        },
      });

      return { tenant, user, verificationToken };
    });

    await this.email.enqueue(
      result.tenant.id,
      {
        to: result.user.email,
        subject: 'Verify your CRM email',
        html: `<p>Hello ${result.user.firstName},</p><p>Verify your email by visiting: <a href="${this.config.get<string>('app.frontendUrl')}/verify-email?token=${result.verificationToken}">Verify email</a></p>`,
      },
      result.user.id,
    );
    await this.audit.record({
      tenantId: result.tenant.id,
      actorId: result.user.id,
      action: 'CREATE',
      entityType: 'Tenant',
      entityId: result.tenant.id,
      ip,
      userAgent,
    });

    return this.issueTokens(result.user.id, result.tenant.id, ip, userAgent);
  }

  /** Shared lockout bookkeeping for password and second-factor failures. */
  private async recordFailedLogin(
    user: { id: string; tenantId: string; failedLoginAttempts: number },
    ip: string | undefined,
    userAgent: string | undefined,
    reason: 'invalid-password' | 'invalid-second-factor',
  ): Promise<void> {
    const attempts = user.failedLoginAttempts + 1;
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: attempts,
        ...(attempts >= MAX_LOGIN_ATTEMPTS
          ? { lockedUntil: new Date(Date.now() + LOCK_DURATION_MINUTES * 60 * 1000) }
          : {}),
      },
    });
    await this.audit.record({
      tenantId: user.tenantId,
      actorId: user.id,
      action: 'LOGIN_FAILED',
      entityType: 'User',
      entityId: user.id,
      ip,
      userAgent,
      changes: { reason },
    });
  }

  async login(dto: LoginDto, ip?: string, userAgent?: string): Promise<AuthResult | { requiresTwoFactor: true; message: string }> {
    const email = dto.email.toLowerCase();
    if (!dto.tenantSlug) {
      const matches = await this.prisma.user.count({ where: { email } });
      if (matches > 1) {
        throw new BadRequestException('tenantSlug is required because this email exists in multiple tenants.');
      }
    }
    const where: Prisma.UserWhereInput = { email };
    if (dto.tenantSlug) {
      (where as { tenant?: { slug: string } }).tenant = { slug: slugify(dto.tenantSlug) };
    }
    const user = await this.prisma.user.findFirst({ where, include: { tenant: true } });
    if (!user) throw new UnauthorizedException('Invalid email or password.');
    if (!user.tenant || !['TRIAL', 'ACTIVE'].includes(user.tenant.status)) {
      throw new UnauthorizedException('Tenant is not active.');
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil <= now) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { lockedUntil: null, failedLoginAttempts: 0 },
      });
      user.lockedUntil = null;
      user.failedLoginAttempts = 0;
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new UnauthorizedException('Account temporarily locked. Try again later.');
    }
    if (user.status !== 'ACTIVE') throw new UnauthorizedException('Account is not active.');

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) {
      await this.recordFailedLogin(user, ip, userAgent, 'invalid-password');
      throw new UnauthorizedException('Invalid email or password.');
    }

    if (user.twoFactorEnabled) {
      let secondFactorValid = false;
      if (dto.recoveryCode) {
        secondFactorValid = await this.consumeRecoveryCode(user.tenantId, user.id, dto.recoveryCode);
      } else if (dto.totpCode && user.twoFactorSecret) {
        secondFactorValid = authenticator.verify({ token: dto.totpCode, secret: user.twoFactorSecret });
      }
      if (!secondFactorValid) {
        await this.recordFailedLogin(user, ip, userAgent, 'invalid-second-factor');
        throw new UnauthorizedException('A valid two-factor code or recovery code is required.');
      }
    }

    const result = await this.issueTokens(user.id, user.tenantId, ip, userAgent);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date(), failedLoginAttempts: 0, lockedUntil: null },
    });
    await this.audit.record({
      tenantId: user.tenantId,
      actorId: user.id,
      action: 'LOGIN',
      entityType: 'User',
      entityId: user.id,
      ip,
      userAgent,
    });
    return result;
  }

  private async issueTokens(userId: string, tenantId: string, ip?: string, userAgent?: string): Promise<AuthResult> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
      select: USER_PUBLIC_SELECT,
    });
    if (!user) throw new UnauthorizedException('User no longer exists.');

    const accessTtl = this.config.get<string>('auth.accessTtl') ?? '900s';
    const refreshTtl = this.config.get<string>('auth.refreshTtl') ?? '7d';
    const expiresIn = this.parseTtl(accessTtl);

    const session = await this.prisma.session.create({
      data: {
        tenantId,
        userId,
        ip,
        userAgent,
        expiresAt: new Date(Date.now() + this.parseTtl(refreshTtl) * 1000),
      },
    });
    const refreshRecord = await this.prisma.refreshToken.create({
      data: { tenantId, userId, tokenHash: 'pending', expiresAt: session.expiresAt, ip, userAgent },
    });

    const common = { sub: userId, tid: tenantId };
    const accessToken = this.jwt.sign(
      { ...common, type: 'access', jti: session.id },
      { secret: this.config.get<string>('auth.accessSecret'), expiresIn: accessTtl as never },
    );
    const refreshToken = this.jwt.sign(
      { ...common, type: 'refresh', jti: refreshRecord.id },
      { secret: this.config.get<string>('auth.refreshSecret'), expiresIn: refreshTtl as never },
    );
    await this.prisma.$transaction([
      this.prisma.refreshToken.update({
        where: { id: refreshRecord.id },
        data: { tokenHash: hashToken(refreshToken) },
      }),
      this.prisma.session.update({
        where: { id: session.id },
        data: { refreshTokenId: refreshRecord.id },
      }),
    ]);

    return {
      user: user as unknown as Record<string, unknown>,
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn,
      emailVerified: Boolean(user.emailVerifiedAt),
    };
  }

  async refresh(dto: RefreshDto, ip?: string, userAgent?: string): Promise<AuthResult> {
    let payload: { sub: string; tid: string; type: string; jti: string };
    try {
      payload = this.jwt.verify(dto.refreshToken, {
        secret: this.config.get<string>('auth.refreshSecret'),
      }) as typeof payload;
    } catch {
      throw new UnauthorizedException('Invalid refresh token.');
    }
    if (payload.type !== 'refresh') throw new UnauthorizedException('Invalid token type.');

    const tokenHash = hashToken(dto.refreshToken);
    const stored = await this.prisma.refreshToken.findFirst({
      where: {
        id: payload.jti,
        userId: payload.sub,
        tenantId: payload.tid,
        tokenHash,
      },
    });
    if (!stored) throw new UnauthorizedException('Refresh token is expired or revoked.');

    if (stored.revokedAt) {
      // A rotated token presented again means the token was stolen or replayed.
      if (stored.replacedById) {
        await this.revokeAllSessions(payload.tid, payload.sub);
        await this.audit.record({
          tenantId: payload.tid,
          actorId: payload.sub,
          action: 'LOGOUT',
          entityType: 'User',
          entityId: payload.sub,
          changes: { reason: 'refresh-token-reuse' },
          ip,
          userAgent,
        });
        throw new UnauthorizedException('Refresh token reuse detected. All sessions have been revoked.');
      }
      throw new UnauthorizedException('Refresh token is expired or revoked.');
    }
    if (stored.expiresAt <= new Date()) throw new UnauthorizedException('Refresh token has expired.');

    const user = await this.prisma.user.findFirst({
      where: {
        id: payload.sub,
        tenantId: payload.tid,
        tenant: { status: { in: ['TRIAL', 'ACTIVE'] } },
      },
    });
    if (!user || user.status !== 'ACTIVE') throw new UnauthorizedException('Account is not active.');

    // Rotation: issue the new pair, revoke the old token and its session, and
    // link them so reuse can be detected on a replay.
    const result = await this.issueTokens(payload.sub, payload.tid, ip, userAgent);
    const replacement = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(result.refreshToken) },
      select: { id: true },
    });
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: now, replacedById: replacement?.id },
      }),
      this.prisma.session.updateMany({
        where: { tenantId: payload.tid, userId: payload.sub, refreshTokenId: stored.id },
        data: { revokedAt: now },
      }),
    ]);
    await this.audit.record({
      tenantId: payload.tid,
      actorId: payload.sub,
      action: 'TOKEN_REFRESH',
      entityType: 'User',
      entityId: payload.sub,
      ip,
      userAgent,
    });
    return result;
  }

  private async revokeAllSessions(tenantId: string, userId: string): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.refreshToken.updateMany({
        where: { tenantId, userId, revokedAt: null },
        data: { revokedAt: now },
      }),
      this.prisma.session.updateMany({
        where: { tenantId, userId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
  }

  async logout(
    tenantId: string,
    userId: string,
    sessionId?: string,
    refreshToken?: string,
  ): Promise<{ loggedOut: true }> {
    const now = new Date();
    const operations: Prisma.PrismaPromise<unknown>[] = [];
    if (sessionId) {
      operations.push(
        this.prisma.session.updateMany({
          where: { id: sessionId, tenantId, userId },
          data: { revokedAt: now },
        }),
      );
    }
    if (refreshToken) {
      try {
        const payload = this.jwt.verify(refreshToken, {
          secret: this.config.get<string>('auth.refreshSecret'),
        }) as { jti?: string; sub?: string; tid?: string };
        if (payload.jti && payload.sub === userId && payload.tid === tenantId) {
          operations.push(
            this.prisma.refreshToken.updateMany({
              where: { id: payload.jti, tenantId, userId },
              data: { revokedAt: now },
            }),
          );
          operations.push(
            this.prisma.session.updateMany({
              where: { refreshTokenId: payload.jti, tenantId, userId },
              data: { revokedAt: now },
            }),
          );
        }
      } catch {
        // An invalid refresh token needs no revocation; the current session is still revoked.
      }
    }
    await this.prisma.$transaction(operations);
    await this.audit.record({
      tenantId,
      actorId: userId,
      action: 'LOGOUT',
      entityType: 'User',
      entityId: userId,
    });
    return { loggedOut: true };
  }

  async logoutAll(tenantId: string, userId: string): Promise<{ revoked: number }> {
    const now = new Date();
    const [tokens, sessions] = await this.prisma.$transaction([
      this.prisma.refreshToken.updateMany({
        where: { tenantId, userId, revokedAt: null },
        data: { revokedAt: now },
      }),
      this.prisma.session.updateMany({
        where: { tenantId, userId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
    await this.audit.record({ tenantId, actorId: userId, action: 'LOGOUT', entityType: 'User', entityId: userId });
    return { revoked: tokens.count + sessions.count };
  }

  async sessions(tenantId: string, userId: string, query: PaginationQueryDto) {
    const where = { tenantId, userId, revokedAt: null, expiresAt: { gt: new Date() } };
    const [items, total] = await Promise.all([
      this.prisma.session.findMany({
        where,
        orderBy: { lastActiveAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.session.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async profile(tenantId: string, userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
      select: {
        ...USER_PUBLIC_SELECT,
        departmentId: true,
        roles: { select: { id: true, name: true, permissions: { select: { name: true } } } },
        teamMemberships: { select: { role: true, team: { select: { id: true, name: true } } } },
      },
    });
    if (!user) throw new UnauthorizedException('User not found.');
    return {
      ...user,
      roles: user.roles.map((role) => role.name),
      permissions: [
        ...new Set(user.roles.flatMap((role) => role.permissions.map((permission) => permission.name))),
      ],
    };
  }

  async changePassword(tenantId: string, userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findFirst({ where: { id: userId, tenantId } });
    if (!user) throw new UnauthorizedException('User not found.');
    if (!(await bcrypt.compare(dto.currentPassword, user.passwordHash))) {
      throw new BadRequestException('Current password is incorrect.');
    }
    const passwordHash = await bcrypt.hash(dto.newPassword, this.config.get<number>('auth.bcryptRounds') ?? 12);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      this.prisma.refreshToken.updateMany({
        where: { tenantId, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.session.updateMany({
        where: { tenantId, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    await this.audit.record({ tenantId, actorId: userId, action: 'PASSWORD_CHANGE', entityType: 'User', entityId: userId });
    return { changed: true };
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<{ message: string }> {
    const email = dto.email.toLowerCase();
    const where: Prisma.UserWhereInput = { email };
    if (dto.tenantSlug) (where as { tenant?: { slug: string } }).tenant = { slug: slugify(dto.tenantSlug) };
    if (!dto.tenantSlug) {
      const matches = await this.prisma.user.count({ where });
      if (matches > 1) {
        // Same generic response to avoid account enumeration.
        return { message: 'If the account exists, a password reset link has been sent.' };
      }
    }
    const user = await this.prisma.user.findFirst({ where });
    // Always return the same message to avoid account enumeration.
    const message = 'If the account exists, a password reset link has been sent.';
    if (!user) return { message };

    const token = randomToken(32);
    await this.prisma.passwordResetToken.create({
      data: {
        tenantId: user.tenantId,
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    await this.email.enqueue(user.tenantId, {
      to: user.email,
      subject: 'Reset your CRM password',
      html: `<p>Use this link to reset your password: <a href="${this.config.get<string>('app.frontendUrl')}/reset-password?token=${token}">Reset password</a></p><p>The link expires in 1 hour.</p>`,
    });
    await this.audit.record({ tenantId: user.tenantId, actorId: user.id, action: 'PASSWORD_RESET', entityType: 'User', entityId: user.id });
    return { message };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ reset: true }> {
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(dto.token) },
    });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestException('Reset token is invalid or expired.');
    }
    const passwordHash = await bcrypt.hash(dto.newPassword, this.config.get<number>('auth.bcryptRounds') ?? 12);
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: record.userId }, data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null } }),
      this.prisma.refreshToken.updateMany({ where: { tenantId: record.tenantId, userId: record.userId }, data: { revokedAt: new Date() } }),
      this.prisma.session.updateMany({ where: { tenantId: record.tenantId, userId: record.userId }, data: { revokedAt: new Date() } }),
    ]);
    return { reset: true };
  }

  async verifyEmail(dto: VerifyEmailDto): Promise<{ verified: true }> {
    const record = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash: hashToken(dto.token) },
    });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestException('Verification token is invalid or expired.');
    }
    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date(), status: 'ACTIVE' } }),
    ]);
    await this.audit.record({
      tenantId: record.tenantId,
      actorId: record.userId,
      action: 'UPDATE',
      entityType: 'User',
      entityId: record.userId,
      changes: { emailVerified: true },
    });
    return { verified: true };
  }

  async resendVerification(tenantId: string, userId: string) {
    const user = await this.prisma.user.findFirst({ where: { id: userId, tenantId } });
    if (!user) throw new UnauthorizedException('User not found.');
    if (user.emailVerifiedAt) throw new BadRequestException('Email is already verified.');
    const token = randomToken(32);
    await this.prisma.emailVerificationToken.create({
      data: {
        tenantId,
        userId,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });
    await this.email.enqueue(tenantId, {
      to: user.email,
      subject: 'Verify your CRM email',
      html: `<p>Verify your email: <a href="${this.config.get<string>('app.frontendUrl')}/verify-email?token=${token}">Verify email</a></p>`,
    });
    return { sent: true };
  }

  /** Step 1: generate and store a TOTP secret (not enabled until verified). */
  async enableTwoFactor(tenantId: string, userId: string) {
    const user = await this.prisma.user.findFirst({ where: { id: userId, tenantId } });
    if (!user) throw new UnauthorizedException('User not found.');
    if (user.twoFactorEnabled) {
      throw new BadRequestException('Two-factor authentication is already enabled.');
    }
    const secret = authenticator.generateSecret();
    await this.prisma.user.update({ where: { id: userId }, data: { twoFactorSecret: secret } });
    const uri = authenticator.keyuri(user.email, this.config.get<string>('app.name') ?? 'CRM', secret);
    await this.audit.record({
      tenantId,
      actorId: userId,
      action: 'UPDATE',
      entityType: 'User',
      entityId: userId,
      changes: { twoFactorSecretIssued: true },
    });
    return { secret, otpauthUrl: uri };
  }

  /** Step 2: confirm a code, enable 2FA and issue hashed recovery codes. */
  async verifyTwoFactor(tenantId: string, userId: string, code: string) {
    const user = await this.prisma.user.findFirst({ where: { id: userId, tenantId } });
    if (!user?.twoFactorSecret) throw new BadRequestException('Request a 2FA secret first.');
    if (!authenticator.verify({ token: code, secret: user.twoFactorSecret })) {
      throw new BadRequestException('Invalid verification code.');
    }
    const { plain, hashes } = this.generateRecoveryCodes();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { twoFactorEnabled: true },
      }),
      this.prisma.twoFactorRecoveryCode.deleteMany({ where: { tenantId, userId } }),
      this.prisma.twoFactorRecoveryCode.createMany({
        data: hashes.map((codeHash) => ({ tenantId, userId, codeHash })),
      }),
    ]);
    await this.audit.record({ tenantId, actorId: userId, action: 'TWO_FACTOR_ENABLE', entityType: 'User', entityId: userId });
    return { enabled: true, recoveryCodes: plain };
  }

  /** Regenerate recovery codes after re-verifying password and TOTP. Old codes are invalidated. */
  async regenerateRecoveryCodes(tenantId: string, userId: string, password: string, code: string) {
    const user = await this.prisma.user.findFirst({ where: { id: userId, tenantId } });
    if (!user) throw new UnauthorizedException('User not found.');
    if (!(await bcrypt.compare(password, user.passwordHash))) {
      throw new BadRequestException('Password is incorrect.');
    }
    if (!user.twoFactorEnabled || !user.twoFactorSecret) {
      throw new BadRequestException('Two-factor authentication is not enabled.');
    }
    if (!authenticator.verify({ token: code, secret: user.twoFactorSecret })) {
      throw new BadRequestException('Invalid verification code.');
    }
    const { plain, hashes } = this.generateRecoveryCodes();
    await this.prisma.$transaction([
      this.prisma.twoFactorRecoveryCode.deleteMany({ where: { tenantId, userId } }),
      this.prisma.twoFactorRecoveryCode.createMany({
        data: hashes.map((codeHash) => ({ tenantId, userId, codeHash })),
      }),
    ]);
    await this.audit.record({
      tenantId,
      actorId: userId,
      action: 'UPDATE',
      entityType: 'TwoFactorRecoveryCode',
      entityId: userId,
    });
    return { recoveryCodes: plain };
  }

  async disableTwoFactor(tenantId: string, userId: string, dto: DisableTwoFactorDto) {
    const user = await this.prisma.user.findFirst({ where: { id: userId, tenantId } });
    if (!user) throw new UnauthorizedException('User not found.');
    if (!(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new BadRequestException('Password is incorrect.');
    }
    if (!user.twoFactorSecret || !authenticator.verify({ token: dto.code, secret: user.twoFactorSecret })) {
      throw new BadRequestException('Invalid verification code.');
    }
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { twoFactorEnabled: false, twoFactorSecret: null },
      }),
      this.prisma.twoFactorRecoveryCode.deleteMany({ where: { tenantId, userId } }),
      this.prisma.refreshToken.updateMany({
        where: { tenantId, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.session.updateMany({
        where: { tenantId, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    await this.audit.record({ tenantId, actorId: userId, action: 'TWO_FACTOR_DISABLE', entityType: 'User', entityId: userId });
    return { enabled: false };
  }
}
