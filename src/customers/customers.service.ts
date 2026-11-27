import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EventBusService } from '@/common/events/event-bus.service';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { recordVisibilityWhere } from '@/common/visibility/visibility.util';
import { AssignCustomerDto, CreateCustomerDto, CustomerQueryDto, SetCustomerTagsDto, UpdateCustomerDto } from './dto/customers.dto';

const CUSTOMER_INCLUDE = {
  owner: { select: { id: true, firstName: true, lastName: true, email: true } },
  team: { select: { id: true, name: true } },
  tags: { select: { id: true, name: true, color: true } },
  _count: { select: { contacts: true, deals: true, leads: true, activities: true, notes: true } },
} satisfies Prisma.CustomerInclude;

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBusService,
  ) {}

  async findAll(tenantId: string, query: CustomerQueryDto, user?: AuthenticatedUser) {
    const where: Prisma.CustomerWhereInput = { tenantId };
    const visibility = recordVisibilityWhere(user, 'Customer');
    if (Object.keys(visibility).length) where.AND = [visibility as Prisma.CustomerWhereInput];
    if (query.status) where.status = query.status;
    if (query.type) where.type = query.type;
    if (query.ownerId) where.ownerId = query.ownerId;
    if (query.teamId) where.teamId = query.teamId;
    if (query.tagId) where.tags = { some: { id: query.tagId } };
    if (query.from || query.to) {
      where.createdAt = {
        ...(query.from ? { gte: query.from } : {}),
        ...(query.to ? { lte: query.to } : {}),
      };
    }
    if (query.search) {
      where.OR = [
        { companyName: { contains: query.search, mode: 'insensitive' } },
        { firstName: { contains: query.search, mode: 'insensitive' } },
        { lastName: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
        { phone: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const sortable = ['createdAt', 'updatedAt', 'companyName', 'firstName', 'email', 'status'];
    const sortBy = sortable.includes(query.sortBy ?? '') ? query.sortBy! : 'createdAt';
    const [items, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        include: CUSTOMER_INCLUDE,
        orderBy: { [sortBy]: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.customer.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string, user?: AuthenticatedUser) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, tenantId, ...(recordVisibilityWhere(user, 'Customer') as Prisma.CustomerWhereInput) },
      include: {
        ...CUSTOMER_INCLUDE,
        contacts: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!customer) throw new NotFoundException('Customer not found.');
    return customer;
  }

  private async validateRelations(tenantId: string, dto: Partial<CreateCustomerDto>) {
    if (dto.ownerId) {
      const owner = await this.prisma.user.findFirst({ where: { id: dto.ownerId, tenantId } });
      if (!owner) throw new BadRequestException('Owner is invalid.');
    }
    if (dto.teamId) {
      const team = await this.prisma.team.findFirst({ where: { id: dto.teamId, tenantId } });
      if (!team) throw new BadRequestException('Team is invalid.');
    }
    if (dto.tagIds?.length) {
      const count = await this.prisma.tag.count({ where: { id: { in: dto.tagIds }, tenantId } });
      if (count !== dto.tagIds.length) throw new BadRequestException('One or more tags are invalid.');
    }
  }

  async create(tenantId: string, actorId: string, dto: CreateCustomerDto) {
    await this.validateRelations(tenantId, dto);
    const customer = await this.prisma.customer.create({
      data: {
        tenantId,
        type: dto.type,
        companyName: dto.companyName,
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: dto.email,
        phone: dto.phone,
        website: dto.website,
        industry: dto.industry,
        status: dto.status ?? 'ACTIVE',
        source: dto.source,
        address: (dto.address ?? {}) as Prisma.InputJsonValue,
        ownerId: dto.ownerId,
        teamId: dto.teamId,
        tags: { connect: (dto.tagIds ?? []).map((id) => ({ id })) },
      },
      include: CUSTOMER_INCLUDE,
    });
    this.events.emit({
      type: 'customer.created',
      tenantId,
      entityType: 'Customer',
      entityId: customer.id,
      actorId,
      payload: { companyName: customer.companyName, email: customer.email },
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Customer', entityId: customer.id });
    return customer;
  }

  async update(tenantId: string, actorId: string, id: string, dto: UpdateCustomerDto, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    await this.validateRelations(tenantId, dto);
    const customer = await this.prisma.customer.update({
      where: { id },
      data: {
        ...dto,
        address: dto.address ? (dto.address as Prisma.InputJsonValue) : undefined,
        tags: dto.tagIds ? { set: dto.tagIds.map((tagId) => ({ id: tagId })) } : undefined,
        tagIds: undefined,
      } as Prisma.CustomerUpdateInput,
      include: CUSTOMER_INCLUDE,
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Customer', entityId: id, changes: dto as unknown as Record<string, unknown> });
    this.events.emit({ type: 'customer.updated', tenantId, entityType: 'Customer', entityId: id, actorId });
    return customer;
  }

  async assign(tenantId: string, actorId: string, id: string, dto: AssignCustomerDto, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    await this.validateRelations(tenantId, dto);
    const customer = await this.prisma.customer.update({
      where: { id },
      data: { ownerId: dto.ownerId, teamId: dto.teamId },
      include: CUSTOMER_INCLUDE,
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Customer', entityId: id, changes: dto as unknown as Record<string, unknown> });
    return customer;
  }

  async setTags(tenantId: string, actorId: string, id: string, dto: SetCustomerTagsDto, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    await this.validateRelations(tenantId, dto);
    const customer = await this.prisma.customer.update({
      where: { id },
      data: { tags: { set: dto.tagIds.map((tagId) => ({ id: tagId })) } },
      include: CUSTOMER_INCLUDE,
    });
    return customer;
  }

  /** Combined chronological communication timeline for a customer. */
  async history(tenantId: string, id: string, query: { limit?: number }, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    const limit = Math.min(query.limit ?? 50, 200);
    const [activities, notes, emails, whatsapp] = await Promise.all([
      this.prisma.activity.findMany({ where: { tenantId, customerId: id }, orderBy: { occurredAt: 'desc' }, take: limit }),
      this.prisma.note.findMany({ where: { tenantId, customerId: id }, orderBy: { createdAt: 'desc' }, take: limit }),
      this.prisma.emailMessage.findMany({
        where: { tenantId, metadata: { path: ['customerId'], equals: id } },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      this.prisma.whatsAppMessage.findMany({ where: { tenantId, customerId: id }, orderBy: { createdAt: 'desc' }, take: limit }),
    ]);
    const timeline = [
      ...activities.map((item) => ({ kind: 'activity' as const, at: item.occurredAt, data: item })),
      ...notes.map((item) => ({ kind: 'note' as const, at: item.createdAt, data: item })),
      ...emails.map((item) => ({ kind: 'email' as const, at: item.createdAt, data: item })),
      ...whatsapp.map((item) => ({ kind: 'whatsapp' as const, at: item.createdAt, data: item })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime());
    return timeline.slice(0, limit);
  }

  async remove(tenantId: string, actorId: string, id: string, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    await this.prisma.customer.delete({ where: { id } });
    this.events.emit({ type: 'customer.deleted', tenantId, entityType: 'Customer', entityId: id, actorId });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Customer', entityId: id });
    return { deleted: true };
  }
}
