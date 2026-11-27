import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DealStatus, Lead, LeadStatus, Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EventBusService } from '@/common/events/event-bus.service';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { recordVisibilityWhere } from '@/common/visibility/visibility.util';

import { LeadScoringService } from './lead-scoring.service';
import {
  AssignLeadDto,
  ConvertLeadDto,
  CreateLeadDto,
  DisqualifyLeadDto,
  LeadQueryDto,
  UpdateLeadDto,
} from './dto/leads.dto';

const LEAD_INCLUDE = {
  owner: { select: { id: true, firstName: true, lastName: true, email: true } },
  team: { select: { id: true, name: true } },
  customer: { select: { id: true, companyName: true, firstName: true, lastName: true } },
  tags: { select: { id: true, name: true, color: true } },
  _count: { select: { activities: true, notes: true, deals: true } },
} satisfies Prisma.LeadInclude;

@Injectable()
export class LeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBusService,
    private readonly scoring: LeadScoringService,
  ) {}

  async findAll(tenantId: string, query: LeadQueryDto, user?: AuthenticatedUser) {
    const where: Prisma.LeadWhereInput = { tenantId };
    const visibility = recordVisibilityWhere(user, 'Lead');
    if (Object.keys(visibility).length) where.AND = [visibility as Prisma.LeadWhereInput];
    if (query.status) where.status = query.status;
    if (query.source) where.source = query.source;
    if (query.ownerId) where.ownerId = query.ownerId;
    if (query.teamId) where.teamId = query.teamId;
    if (query.minScore !== undefined) where.score = { gte: query.minScore };
    if (query.tagId) where.tags = { some: { id: query.tagId } };
    if (query.from || query.to) {
      where.createdAt = {
        ...(query.from ? { gte: query.from } : {}),
        ...(query.to ? { lte: query.to } : {}),
      };
    }
    if (query.search) {
      where.OR = [
        { firstName: { contains: query.search, mode: 'insensitive' } },
        { lastName: { contains: query.search, mode: 'insensitive' } },
        { company: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const sortable = ['createdAt', 'updatedAt', 'score', 'firstName', 'status'];
    const sortBy = sortable.includes(query.sortBy ?? '') ? query.sortBy! : 'createdAt';
    const [items, total] = await Promise.all([
      this.prisma.lead.findMany({
        where,
        include: LEAD_INCLUDE,
        orderBy: { [sortBy]: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.lead.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string, user?: AuthenticatedUser) {
    const lead = await this.prisma.lead.findFirst({
      where: { id, tenantId, ...(recordVisibilityWhere(user, 'Lead') as Prisma.LeadWhereInput) },
      include: { ...LEAD_INCLUDE, scores: { orderBy: { createdAt: 'desc' }, take: 10 } },
    });
    if (!lead) throw new NotFoundException('Lead not found.');
    return lead;
  }

  private async validateRelations(tenantId: string, dto: Partial<CreateLeadDto>) {
    if (dto.ownerId) {
      const owner = await this.prisma.user.findFirst({ where: { id: dto.ownerId, tenantId } });
      if (!owner) throw new BadRequestException('Owner is invalid.');
    }
    if (dto.teamId) {
      const team = await this.prisma.team.findFirst({ where: { id: dto.teamId, tenantId } });
      if (!team) throw new BadRequestException('Team is invalid.');
    }
    if (dto.customerId) {
      const customer = await this.prisma.customer.findFirst({ where: { id: dto.customerId, tenantId } });
      if (!customer) throw new BadRequestException('Customer is invalid.');
    }
    if (dto.tagIds?.length) {
      const count = await this.prisma.tag.count({ where: { id: { in: dto.tagIds }, tenantId } });
      if (count !== dto.tagIds.length) throw new BadRequestException('One or more tags are invalid.');
    }
  }

  async create(tenantId: string, actorId: string, dto: CreateLeadDto) {
    await this.validateRelations(tenantId, dto);
    const lead = await this.prisma.lead.create({
      data: {
        tenantId,
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: dto.email,
        phone: dto.phone,
        company: dto.company,
        jobTitle: dto.jobTitle,
        source: dto.source ?? 'OTHER',
        status: dto.status ?? 'NEW',
        ownerId: dto.ownerId ?? actorId,
        teamId: dto.teamId,
        customerId: dto.customerId,
        tags: { connect: (dto.tagIds ?? []).map((id) => ({ id })) },
      },
      include: LEAD_INCLUDE,
    });
    const score = await this.scoring.recalculate(tenantId, lead.id, actorId);
    this.events.emit({
      type: 'lead.created',
      tenantId,
      entityType: 'Lead',
      entityId: lead.id,
      actorId,
      payload: { source: lead.source, score: score.score },
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Lead', entityId: lead.id });
    return this.findOne(tenantId, lead.id);
  }

  async update(tenantId: string, actorId: string, id: string, dto: UpdateLeadDto, user?: AuthenticatedUser) {
    const existing = await this.findOne(tenantId, id, user);
    await this.validateRelations(tenantId, dto);
    await this.prisma.lead.update({
      where: { id },
      data: {
        ...dto,
        tags: dto.tagIds ? { set: dto.tagIds.map((tagId) => ({ id: tagId })) } : undefined,
        tagIds: undefined,
      } as Prisma.LeadUpdateInput,
    });
    if (existing.status !== dto.status || dto.email || dto.phone || dto.company || dto.jobTitle || dto.source) {
      await this.scoring.recalculate(tenantId, id, actorId);
    }
    this.events.emit({
      type: 'lead.updated',
      tenantId,
      entityType: 'Lead',
      entityId: id,
      actorId,
      payload: { status: dto.status ?? existing.status },
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Lead', entityId: id, changes: dto as unknown as Record<string, unknown> });
    return this.findOne(tenantId, id, user);
  }

  async assign(tenantId: string, actorId: string, id: string, dto: AssignLeadDto, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    await this.validateRelations(tenantId, dto);
    const lead = await this.prisma.lead.update({
      where: { id },
      data: { ownerId: dto.ownerId, teamId: dto.teamId },
      include: LEAD_INCLUDE,
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Lead', entityId: id, changes: dto as unknown as Record<string, unknown> });
    return lead;
  }

  async qualify(tenantId: string, actorId: string, id: string, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    const lead = await this.prisma.lead.update({
      where: { id },
      data: { status: LeadStatus.QUALIFIED, qualifiedAt: new Date() },
    });
    await this.scoring.recalculate(tenantId, id, actorId);
    this.events.emit({ type: 'lead.qualified', tenantId, entityType: 'Lead', entityId: id, actorId });
    return lead;
  }

  async disqualify(tenantId: string, actorId: string, id: string, dto: DisqualifyLeadDto, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    const lead = await this.prisma.lead.update({
      where: { id },
      data: { status: LeadStatus.DISQUALIFIED, disqualifiedReason: dto.reason },
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Lead', entityId: id, changes: { status: 'DISQUALIFIED' } });
    return lead;
  }

  async recalculate(tenantId: string, actorId: string, id: string, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    return this.scoring.recalculate(tenantId, id, actorId);
  }

  scoreHistory(tenantId: string, id: string, user?: AuthenticatedUser) {
    return this.scoring.history(tenantId, id);
  }

  /**
   * Converts a lead into a customer (and optionally a deal) atomically,
   * re-associating all related activities/notes/tasks/documents.
   */
  async convert(tenantId: string, actorId: string, id: string, dto: ConvertLeadDto, user?: AuthenticatedUser) {
    const lead = await this.findOne(tenantId, id, user) as Lead;
    if (lead.convertedAt) throw new BadRequestException('Lead has already been converted.');

    const result = await this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({
        data: {
          tenantId,
          type: lead.company ? 'COMPANY' : 'INDIVIDUAL',
          companyName: lead.company,
          firstName: lead.firstName,
          lastName: lead.lastName,
          email: lead.email,
          phone: lead.phone,
          source: lead.source,
          ownerId: lead.ownerId,
          teamId: lead.teamId,
          status: 'ACTIVE',
        },
      });

      let dealId: string | null = null;
      if (dto.createDeal) {
        const pipelineId =
          dto.pipelineId ??
          (await tx.pipeline.findFirst({ where: { tenantId, isDefault: true } }))?.id ??
          (await tx.pipeline.findFirst({ where: { tenantId } }))?.id;
        if (!pipelineId) throw new BadRequestException('Create a pipeline before converting a lead into a deal.');
        const stageId =
          dto.stageId ??
          (await tx.pipelineStage.findFirst({ where: { tenantId, pipelineId }, orderBy: { position: 'asc' } }))?.id;
        if (!stageId) throw new BadRequestException('Pipeline has no stages.');
        const deal = await tx.deal.create({
          data: {
            tenantId,
            name: `${lead.company ?? `${lead.firstName} ${lead.lastName ?? ''}`} - Deal`,
            pipelineId,
            stageId,
            customerId: customer.id,
            leadId: lead.id,
            value: dto.dealValue ?? 0,
            currency: dto.currency ?? 'USD',
            probability: 0,
            ownerId: lead.ownerId,
            teamId: lead.teamId,
            status: DealStatus.OPEN,
          },
        });
        dealId = deal.id;
      }

      await tx.activity.updateMany({ where: { tenantId, leadId: id }, data: { customerId: customer.id } });
      await tx.note.updateMany({ where: { tenantId, leadId: id }, data: { customerId: customer.id } });
      await tx.task.updateMany({ where: { tenantId, leadId: id }, data: { customerId: customer.id } });
      await tx.document.updateMany({ where: { tenantId, leadId: id }, data: { customerId: customer.id } });

      await tx.lead.update({
        where: { id },
        data: {
          status: LeadStatus.WON,
          convertedAt: new Date(),
          convertedCustomerId: customer.id,
          convertedDealId: dealId,
        },
      });
      return { customerId: customer.id, dealId };
    });

    this.events.emit({
      type: 'customer.created',
      tenantId,
      entityType: 'Customer',
      entityId: result.customerId,
      actorId,
    });
    this.events.emit({
      type: 'lead.converted',
      tenantId,
      entityType: 'Lead',
      entityId: id,
      actorId,
      payload: result,
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Lead', entityId: id, changes: { converted: true, ...result } });
    return { leadId: id, ...result };
  }

  async remove(tenantId: string, actorId: string, id: string, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    await this.prisma.lead.delete({ where: { id } });
    this.events.emit({ type: 'lead.deleted', tenantId, entityType: 'Lead', entityId: id, actorId });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Lead', entityId: id });
    return { deleted: true };
  }
}
