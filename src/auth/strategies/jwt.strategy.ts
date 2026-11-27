import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '@/prisma/prisma.service';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { visibilityModeFromSettings } from '@/common/visibility/visibility.util';

interface JwtPayload {
  sub: string;
  tid: string;
  type: string;
  jti: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('auth.accessSecret') ?? '',
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    if (payload.type !== 'access') throw new UnauthorizedException('Invalid token type.');
    const user = await this.prisma.user.findFirst({
      where: {
        id: payload.sub,
        tenantId: payload.tid,
        status: 'ACTIVE',
        tenant: { status: { in: ['TRIAL', 'ACTIVE'] } },
        sessions: {
          some: {
            id: payload.jti,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
        },
      },
      include: {
        roles: { include: { permissions: true } },
        teamMemberships: { select: { teamId: true } },
        tenant: { select: { settings: true } },
      },
    });
    if (!user) throw new UnauthorizedException('Session is no longer valid.');

    const permissions = [
      ...new Set(user.roles.flatMap((role) => role.permissions.map((permission) => permission.name))),
    ];
    return {
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      status: user.status,
      teamIds: user.teamMemberships.map((membership) => membership.teamId),
      visibilityMode: visibilityModeFromSettings(user.tenant?.settings),
      roles: user.roles.map((role) => role.name),
      permissions,
      sessionId: payload.jti,
      emailVerifiedAt: user.emailVerifiedAt,
    };
  }
}
