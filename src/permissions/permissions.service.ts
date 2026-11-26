import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { isCanonicalPermissionName, PERMISSION_NAME_PATTERN } from '@/auth/auth.constants';
import { buildPaginatedResult, PaginationQueryDto } from '@/common/dto/pagination.dto';

export interface PermissionActor {
  tenantId: string;
  actorId: string;
}

@Injectable()
export class PermissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(query: PaginationQueryDto) {
    const where: Prisma.PermissionWhereInput = query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { resource: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {};
    const [items, total] = await Promise.all([
      this.prisma.permission.findMany({
        where,
        orderBy: { name: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.permission.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(id: string) {
    const permission = await this.prisma.permission.findUnique({ where: { id } });
    if (!permission) throw new NotFoundException('Permission not found.');
    return permission;
  }

  /**
   * The catalogue is shared by every tenant. Only names from the canonical
   * catalogue may be created, so a tenant can never introduce a wildcard
   * permission such as `*` or `deals:*` and grant itself unrestricted access.
   */
  async create(data: { name: string; resource: string; action: string; description?: string }, actor: PermissionActor) {
    if (!PERMISSION_NAME_PATTERN.test(data.name) || !isCanonicalPermissionName(data.name)) {
      throw new BadRequestException('Permission name must be a canonical catalogue entry.');
    }
    const matchesCatalogue =
      canonicalEntryMatches(data);
    if (!matchesCatalogue) {
      throw new BadRequestException('Permission resource/action does not match its name.');
    }
    const exists = await this.prisma.permission.findUnique({ where: { name: data.name } });
    if (exists) throw new ConflictException('Permission already exists.');
    const permission = await this.prisma.permission.create({ data });
    await this.audit.record({
      tenantId: actor.tenantId,
      actorId: actor.actorId,
      action: 'CREATE',
      entityType: 'Permission',
      entityId: permission.id,
      changes: { name: permission.name },
    });
    return permission;
  }

  async remove(id: string, actor: PermissionActor) {
    const permission = await this.findOne(id);
    if (isCanonicalPermissionName(permission.name)) {
      throw new BadRequestException('Canonical permissions are immutable.');
    }
    const roles = await this.prisma.role.count({ where: { permissions: { some: { id } } } });
    if (roles > 0) throw new BadRequestException('Permission is assigned to one or more roles.');
    await this.prisma.permission.delete({ where: { id } });
    await this.audit.record({
      tenantId: actor.tenantId,
      actorId: actor.actorId,
      action: 'DELETE',
      entityType: 'Permission',
      entityId: id,
      changes: { name: permission.name },
    });
    return { deleted: true };
  }
}

function canonicalEntryMatches(data: { name: string; resource: string; action: string }): boolean {
  return data.name === `${data.resource}:${data.action}`;
}
