import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiKeyStatus, IntegrationStatus, Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { encrypt, generateApiKey } from '@/common/utils/crypto.util';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { CreateApiKeyDto, CreateIntegrationDto, IntegrationQueryDto, UpdateIntegrationDto } from './dto/integrations.dto';

const INTEGRATION_SELECT = {
  id: true,
  tenantId: true,
  provider: true,
  name: true,
  config: true,
  status: true,
  lastSyncAt: true,
  error: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.IntegrationSelect;

@Injectable()
export class IntegrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  async integrations(tenantId: string, query: IntegrationQueryDto) {
    const where: Prisma.IntegrationWhereInput = { tenantId };
    const [items, total] = await Promise.all([
      this.prisma.integration.findMany({
        where,
        select: INTEGRATION_SELECT,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.integration.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async integration(tenantId: string, id: string) {
    const integration = await this.prisma.integration.findFirst({
      where: { id, tenantId },
      select: INTEGRATION_SELECT,
    });
    if (!integration) throw new NotFoundException('Integration not found.');
    return integration;
  }

  async upsertIntegration(tenantId: string, actorId: string, dto: CreateIntegrationDto) {
    const key = this.config.get<string>('auth.encryptionKey') ?? '';
    const credentials = dto.credentials ? encrypt(dto.credentials, key) : undefined;
    const integration = await this.prisma.integration.upsert({
      where: { tenantId_provider: { tenantId, provider: dto.provider } },
      update: {
        name: dto.name,
        config: dto.config ? (dto.config as Prisma.InputJsonValue) : undefined,
        credentials,
        status: IntegrationStatus.ACTIVE,
        error: null,
      },
      create: {
        tenantId,
        provider: dto.provider,
        name: dto.name,
        config: (dto.config ?? {}) as Prisma.InputJsonValue,
        credentials,
        status: IntegrationStatus.ACTIVE,
        createdById: actorId,
      },
      select: INTEGRATION_SELECT,
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Integration', entityId: integration.id });
    return integration;
  }

  async updateIntegration(tenantId: string, actorId: string, id: string, dto: UpdateIntegrationDto) {
    await this.integration(tenantId, id);
    const key = this.config.get<string>('auth.encryptionKey') ?? '';
    const integration = await this.prisma.integration.update({
      where: { id },
      data: {
        name: dto.name,
        config: dto.config ? (dto.config as Prisma.InputJsonValue) : undefined,
        credentials: dto.credentials ? encrypt(dto.credentials, key) : undefined,
        status: dto.status as IntegrationStatus | undefined,
      },
      select: INTEGRATION_SELECT,
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Integration', entityId: id });
    return integration;
  }

  async removeIntegration(tenantId: string, actorId: string, id: string) {
    await this.integration(tenantId, id);
    await this.prisma.integration.delete({ where: { id } });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Integration', entityId: id });
    return { deleted: true };
  }

  async apiKeys(tenantId: string, query: IntegrationQueryDto) {
    const where: Prisma.ApiKeyWhereInput = { tenantId };
    const [items, total] = await Promise.all([
      this.prisma.apiKey.findMany({
        where,
        select: {
          id: true,
          name: true,
          prefix: true,
          scopes: true,
          status: true,
          lastUsedAt: true,
          expiresAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.apiKey.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findApiKey(tenantId: string, id: string) {
    const key = await this.prisma.apiKey.findFirst({
      where: { id, tenantId },
      select: {
        id: true,
        name: true,
        prefix: true,
        scopes: true,
        status: true,
        lastUsedAt: true,
        expiresAt: true,
        createdAt: true,
      },
    });
    if (!key) throw new NotFoundException('API key not found.');
    return key;
  }

  /** An API key must never grant more access than the person creating it has. */
  private async assertScopesAllowed(tenantId: string, actorId: string, scopes: string[]): Promise<void> {
    if (!scopes.length) throw new ForbiddenException('An API key needs at least one scope.');
    const user = await this.prisma.user.findFirst({
      where: { id: actorId, tenantId },
      include: { roles: { include: { permissions: true } } },
    });
    const held = new Set(user?.roles.flatMap((role) => role.permissions.map((permission) => permission.name)) ?? []);
    const escalation = scopes.filter(
      (scope) =>
        scope !== '*' &&
        scope !== '*:*' &&
        !held.has(scope) &&
        !held.has(`${scope.split(':')[0]}:*`),
    );
    if (escalation.length || (!user?.roles.some((role) => role.name === 'ADMIN') && scopes.some((s) => s === '*' || s === '*:*'))) {
      throw new ForbiddenException('API key scopes cannot exceed your own permissions.');
    }
  }

  /** Returns the plaintext key once; only its hash is persisted. */
  async createApiKey(tenantId: string, actorId: string, dto: CreateApiKeyDto) {
    await this.assertScopesAllowed(tenantId, actorId, dto.scopes);
    const { key, prefix, hash } = generateApiKey();
    const apiKey = await this.prisma.apiKey.create({
      data: {
        tenantId,
        name: dto.name,
        prefix,
        keyHash: hash,
        scopes: dto.scopes,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        createdById: actorId,
        status: ApiKeyStatus.ACTIVE,
      },
      select: { id: true, name: true, prefix: true, scopes: true, expiresAt: true, createdAt: true },
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'ApiKey', entityId: apiKey.id });
    return { ...apiKey, key };
  }

  async revokeApiKey(tenantId: string, actorId: string, id: string) {
    const apiKey = await this.prisma.apiKey.findFirst({ where: { id, tenantId } });
    if (!apiKey) throw new NotFoundException('API key not found.');
    await this.prisma.apiKey.update({ where: { id, tenantId }, data: { status: ApiKeyStatus.REVOKED } });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'ApiKey', entityId: id, changes: { status: 'REVOKED' } });
    return { revoked: true };
  }
}
