import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '@/prisma/prisma.service';
import { hashToken } from '@/common/utils/crypto.util';

export const API_KEY_SCOPES_KEY = 'apiKeyScopes';
export const ApiKeyScopes = (...scopes: string[]) => SetMetadata(API_KEY_SCOPES_KEY, scopes);

export interface ApiKeyRequestContext {
  tenantId: string;
  apiKeyId: string;
  scopes: string[];
  createdById: string | null;
}

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const raw = request.headers['x-api-key'] as string | undefined;
    if (!raw) throw new UnauthorizedException('An API key is required.');

    const apiKey = await this.prisma.apiKey.findFirst({
      where: {
        keyHash: hashToken(raw),
        tenant: { status: { in: ['TRIAL', 'ACTIVE'] } },
      },
    });
    if (
      !apiKey ||
      apiKey.status !== 'ACTIVE' ||
      (apiKey.expiresAt && apiKey.expiresAt < new Date())
    ) {
      throw new UnauthorizedException('Invalid, revoked or expired API key.');
    }
    await this.prisma.apiKey.update({
      where: { id: apiKey.id },
      data: { lastUsedAt: new Date() },
    });

    const requiredScopes = this.reflector.getAllAndOverride<string[]>(API_KEY_SCOPES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requiredScopes?.length) {
      const scopes = apiKey.scopes;
      const allowed =
        scopes.includes('*') ||
        scopes.includes('*:*') ||
        requiredScopes.every(
          (scope) => scopes.includes(scope) || scopes.includes(`${scope.split(':')[0]}:*`),
        );
      if (!allowed) throw new ForbiddenException('API key lacks the required scope.');
    }

    request.apiKey = {
      tenantId: apiKey.tenantId,
      apiKeyId: apiKey.id,
      scopes: apiKey.scopes,
      createdById: apiKey.createdById,
    } as ApiKeyRequestContext;
    return true;
  }
}
