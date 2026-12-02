import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ActivityType, Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { addVisibility, relatedVisibilityWhere, visibleParentWhere } from '@/common/visibility/visibility.util';

import { ActivityQueryDto, CreateActivityDto } from './dto/activities.dto';

@Injectable()
export class ActivitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(tenantId: string, query: ActivityQueryDto, user?: AuthenticatedUser) {
    const where: Prisma.ActivityWhereInput = { tenantId };
    addVisibility(where, relatedVisibilityWhere(user, ['customer', 'contact', 'lead', 'deal'], 'actorId'));
    if (query.type) where.type = query.type;
    if (query.customerId) where.customerId = query.customerId;
    if (query.contactId) where.contactId = query.contactId;
    if (query.leadId) where.leadId = query.leadId;
    if (query.dealId) where.dealId = query.dealId;
    if (query.from || query.to) {
      where.occurredAt = {
        ...(query.from ? { gte: query.from } : {}),
        ...(query.to ? { lte: query.to } : {}),
      };
    }
    if (query.search) where.body = { contains: query.search, mode: 'insensitive' };
    const [items, total] = await Promise.all([
      this.prisma.activity.findMany({
        where,
        orderBy: { occurredAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.activity.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  /** Generic timeline helper for any supported entity. */
  timeline(tenantId: string, entityType: 'customer' | 'contact' | 'lead' | 'deal', entityId: string, limit = 100, user?: AuthenticatedUser) {
    const field = `${entityType}Id` as 'customerId' | 'contactId' | 'leadId' | 'dealId';
    const where: Prisma.ActivityWhereInput = { tenantId, [field]: entityId };
    addVisibility(where, relatedVisibilityWhere(user, ['customer', 'contact', 'lead', 'deal'], 'actorId'));
    return this.prisma.activity.findMany({
      where,
      orderBy: { occurredAt: 'desc' },
      take: Math.min(limit, 200),
    });
  }

  async create(tenantId: string, actorId: string, dto: CreateActivityDto, user?: AuthenticatedUser) {
    const associations = [
      ['customer', dto.customerId],
      ['contact', dto.contactId],
      ['lead', dto.leadId],
      ['deal', dto.dealId],
    ] as const;
    for (const [kind, id] of associations) {
      if (!id) continue;
      let found: { id: string } | null = null;
      switch (kind) {
       case 'customer':
          found = await this.prisma.customer.findFirst({ where: { id, tenantId, ...visibleParentWhere(user, kind as 'customer' | 'contact' | 'lead' | 'deal') }, select: { id: true } });
          break;
        case 'contact':
          found = await this.prisma.contact.findFirst({ where: { id, tenantId, ...visibleParentWhere(user, kind as 'customer' | 'contact' | 'lead' | 'deal') }, select: { id: true } });
          break;
        case 'lead':
          found = await this.prisma.lead.findFirst({ where: { id, tenantId, ...visibleParentWhere(user, kind as 'customer' | 'contact' | 'lead' | 'deal') }, select: { id: true } });
          break;
        case 'deal':
          found = await this.prisma.deal.findFirst({ where: { id, tenantId, ...visibleParentWhere(user, kind as 'customer' | 'contact' | 'lead' | 'deal') }, select: { id: true } });
          break;
      }
      if (!found) throw new BadRequestException(`Invalid ${kind}.`);
    }
    const activity = await this.prisma.activity.create({
      data: {
        tenantId,
        type: dto.type,
        subject: dto.subject,
        body: dto.body,
        occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : new Date(),
        actorId: dto.actorId ?? actorId,
        customerId: dto.customerId,
        contactId: dto.contactId,
        leadId: dto.leadId,
        dealId: dto.dealId,
        metadata: (dto.metadata ?? {}) as Prisma.InputJsonValue,
      },
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Activity', entityId: activity.id });
    return activity;
  }

  /** Records system-generated changes to a customer record. */
  async recordChange(tenantId: string, customerId: string, actorId: string, changes: Record<string, unknown>) {
    return this.prisma.activity.create({
      data: {
        tenantId,
        type: ActivityType.STATUS_CHANGE,
        subject: 'Customer record updated',
        occurredAt: new Date(),
        actorId,
        customerId,
        metadata: changes as Prisma.InputJsonValue,
      },
    });
  }

  async findOne(tenantId: string, id: string, user?: AuthenticatedUser) {
    const activity = await this.prisma.activity.findFirst({
      where: {
        id,
        tenantId,
        ...(relatedVisibilityWhere(user, ['customer', 'contact', 'lead', 'deal'], 'actorId') as Prisma.ActivityWhereInput),
      },
    });
    if (!activity) throw new NotFoundException('Activity not found.');
    return activity;
  }

  async update(tenantId: string, actorId: string, id: string, dto: Partial<CreateActivityDto>, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    const activity = await this.prisma.activity.update({
      where: { id },
      data: {
        type: dto.type,
        subject: dto.subject,
        body: dto.body,
        ...(dto.occurredAt ? { occurredAt: new Date(dto.occurredAt) } : {}),
        metadata: dto.metadata ? (dto.metadata as Prisma.InputJsonValue) : undefined,
      },
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Activity', entityId: id });
    return activity;
  }

  async remove(tenantId: string, actorId: string, id: string, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    await this.prisma.activity.delete({ where: { id } });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Activity', entityId: id });
    return { deleted: true };
  }
}
