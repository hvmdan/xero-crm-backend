import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { isAdministrator, isPrivilegedRoleName } from '@/common/guards/privileged-role.util';
import { AssignPermissionsDto, CreateRoleDto, RoleQueryDto, UpdateRoleDto } from './dto/roles.dto';

const ROLE_INCLUDE = { permissions: { select: { id: true, name: true, resource: true, action: true } } } satisfies Prisma.RoleInclude;

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(tenantId: string, query: RoleQueryDto) {
    const where: Prisma.RoleWhereInput = {
      tenantId,
      ...(query.search
        ? { name: { contains: query.search, mode: 'insensitive' } }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.role.findMany({
        where,
        include: ROLE_INCLUDE,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.role.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string) {
    const role = await this.prisma.role.findFirst({ where: { id, tenantId }, include: ROLE_INCLUDE });
    if (!role) throw new NotFoundException('Role not found.');
    return role;
  }

  private assertRoleName(actorRoles: string[], name: string): void {
    if (isPrivilegedRoleName(name) && !isAdministrator(actorRoles)) {
      throw new ForbiddenException('Only an administrator may create or rename a privileged role.');
    }
  }

  /**
   * A non-admin may never grant a permission they do not already hold. This
   * prevents a `roles:write` holder from building an all-permissions role.
   */
  private async validatePermissions(
    ids: string[],
    actorRoles: string[],
    actorPermissions: string[],
  ): Promise<void> {
    const permissions = await this.prisma.permission.findMany({
      where: { id: { in: ids } },
      select: { name: true },
    });
    if (permissions.length !== ids.length) {
      throw new BadRequestException('One or more permissions are invalid.');
    }
    if (!isAdministrator(actorRoles)) {
      const unheld = permissions.filter((permission) => !actorPermissions.includes(permission.name));
      if (unheld.length) {
        throw new ForbiddenException('You cannot grant permissions you do not hold.');
      }
    }
  }

  async create(
    tenantId: string,
    actorId: string,
    actorRoles: string[],
    actorPermissions: string[],
    dto: CreateRoleDto,
  ) {
    const name = dto.name.toUpperCase();
    this.assertRoleName(actorRoles, name);
    const exists = await this.prisma.role.findFirst({ where: { tenantId, name } });
    if (exists) throw new ConflictException('A role with this name already exists.');
    const permissionIds = dto.permissionIds ?? [];
    await this.validatePermissions(permissionIds, actorRoles, actorPermissions);
    const role = await this.prisma.role.create({
      data: {
        tenantId,
        name,
        description: dto.description,
        permissions: { connect: permissionIds.map((id) => ({ id })) },
      },
      include: ROLE_INCLUDE,
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Role', entityId: role.id });
    return role;
  }

  async update(
    tenantId: string,
    actorId: string,
    actorRoles: string[],
    actorPermissions: string[],
    id: string,
    dto: UpdateRoleDto,
  ) {
    const existing = await this.findOne(tenantId, id);
    if (!isAdministrator(actorRoles) && isPrivilegedRoleName(existing.name)) {
      throw new ForbiddenException('Only an administrator may modify a privileged role.');
    }
    if (dto.name) this.assertRoleName(actorRoles, dto.name.toUpperCase());
    if (dto.permissionIds) {
      await this.validatePermissions(dto.permissionIds, actorRoles, actorPermissions);
    }
    const role = await this.prisma.role.update({
      where: { id },
      data: {
        ...(dto.name ? { name: dto.name.toUpperCase() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.permissionIds
          ? { permissions: { set: dto.permissionIds.map((permissionId) => ({ id: permissionId })) } }
          : {}),
      },
      include: ROLE_INCLUDE,
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Role', entityId: id, changes: dto as unknown as Record<string, unknown> });
    return role;
  }

  async assignPermissions(
    tenantId: string,
    actorId: string,
    actorRoles: string[],
    actorPermissions: string[],
    id: string,
    dto: AssignPermissionsDto,
  ) {
    const existing = await this.findOne(tenantId, id);
    if (!isAdministrator(actorRoles) && isPrivilegedRoleName(existing.name)) {
      throw new ForbiddenException('Only an administrator may modify a privileged role.');
    }
    await this.validatePermissions(dto.permissionIds, actorRoles, actorPermissions);
    const role = await this.prisma.role.update({
      where: { id },
      data: { permissions: { set: dto.permissionIds.map((permissionId) => ({ id: permissionId })) } },
      include: ROLE_INCLUDE,
    });
    await this.audit.record({ tenantId, actorId, action: 'PERMISSION_GRANT', entityType: 'Role', entityId: id, changes: { permissionIds: dto.permissionIds } });
    return role;
  }

  async remove(tenantId: string, actorId: string, actorRoles: string[], id: string) {
    const role = await this.findOne(tenantId, id);
    if (isPrivilegedRoleName(role.name) && !isAdministrator(actorRoles)) {
      throw new ForbiddenException('Only an administrator may delete a privileged role.');
    }
    if (role.isSystem) throw new BadRequestException('System roles cannot be deleted.');
    const assigned = await this.prisma.user.count({ where: { tenantId, roles: { some: { id } } } });
    if (assigned > 0) throw new BadRequestException('Unassign this role from all users before deleting it.');
    await this.prisma.role.delete({ where: { id } });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Role', entityId: id });
    return { deleted: true };
  }

  async members(tenantId: string, id: string, query: RoleQueryDto) {
    await this.findOne(tenantId, id);
    const where = { tenantId, roles: { some: { id } } };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: { id: true, email: true, firstName: true, lastName: true, status: true },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }
}
