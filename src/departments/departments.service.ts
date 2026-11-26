import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { CreateDepartmentDto, DepartmentQueryDto, UpdateDepartmentDto } from './dto/departments.dto';

@Injectable()
export class DepartmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(tenantId: string, query: DepartmentQueryDto) {
    const where: Prisma.DepartmentWhereInput = {
      tenantId,
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.department.findMany({
        where,
        include: { _count: { select: { users: true, children: true } }, parent: { select: { id: true, name: true } } },
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.department.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string) {
    const department = await this.prisma.department.findFirst({
      where: { id, tenantId },
      include: { parent: { select: { id: true, name: true } }, children: { select: { id: true, name: true } } },
    });
    if (!department) throw new NotFoundException('Department not found.');
    return department;
  }

  /** Full tenant hierarchy, useful for UI trees. */
  tree(tenantId: string) {
    return this.prisma.department.findMany({
      where: { tenantId },
      select: { id: true, name: true, parentId: true, managerId: true },
      orderBy: { name: 'asc' },
    });
  }

  private async validateParent(tenantId: string, parentId: string | undefined, selfId?: string) {
    if (!parentId) return;
    if (parentId === selfId) throw new BadRequestException('A department cannot be its own parent.');
    const parent = await this.prisma.department.findFirst({ where: { id: parentId, tenantId } });
    if (!parent) throw new BadRequestException('Parent department is invalid.');
  }

  async create(tenantId: string, actorId: string, dto: CreateDepartmentDto) {
    const exists = await this.prisma.department.findFirst({ where: { tenantId, name: dto.name } });
    if (exists) throw new ConflictException('A department with this name already exists.');
    await this.validateParent(tenantId, dto.parentId);
    const department = await this.prisma.department.create({
      data: {
        tenantId,
        name: dto.name,
        description: dto.description,
        parentId: dto.parentId,
      },
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Department', entityId: department.id });
    return department;
  }

  async update(tenantId: string, actorId: string, id: string, dto: UpdateDepartmentDto) {
    await this.findOne(tenantId, id);
    await this.validateParent(tenantId, dto.parentId, id);
    const department = await this.prisma.department.update({
      where: { id },
      data: {
        name: dto.name,
        description: dto.description,
        parentId: dto.parentId,
      },
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Department', entityId: id, changes: dto as unknown as Record<string, unknown> });
    return department;
  }

  async remove(tenantId: string, actorId: string, id: string) {
    await this.findOne(tenantId, id);
    const children = await this.prisma.department.count({ where: { tenantId, parentId: id } });
    const users = await this.prisma.user.count({ where: { tenantId, departmentId: id } });
    if (children || users) {
      throw new BadRequestException('Reassign child departments and users before deleting.');
    }
    await this.prisma.department.delete({ where: { id } });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Department', entityId: id });
    return { deleted: true };
  }
}
