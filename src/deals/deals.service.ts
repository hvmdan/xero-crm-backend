import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DealStatus, Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EventBusService } from '@/common/events/event-bus.service';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { recordVisibilityWhere } from '@/common/visibility/visibility.util';

import { AssignDealDto, CloseDealDto, CreateDealDto, DealQueryDto, MoveStageDto, UpdateDealDto } from './dto/deals.dto';

const DEAL_INCLUDE = {
  pipeline: { select: { id: true, name: true } },
  stage: { select: { id: true, name: true, probability: true, color: true, isClosed: true, isWon: true } },
  customer: { select: { id: true, companyName: true, firstName: true, lastName: true } },
  lead: { select: { id: true, firstName: true, lastName: true, company: true } },
  owner: { select: { id: true, firstName: true, lastName: true, email: true } },
  team: { select: { id: true, name: true } },
  tags: { select: { id: true, name: true, color: true } },
} satisfies Prisma.DealInclude;

@Injectable()
export class DealsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBusService,
  ) {}

  async findAll(tenantId: string, query: DealQueryDto, user?: AuthenticatedUser) {
    const where: Prisma.DealWhereInput = { tenantId };
    const visibility = recordVisibilityWhere(user, 'Deal');
    if (Object.keys(visibility).length) where.AND = [visibility as Prisma.DealWhereInput];
    if (query.pipelineId) where.pipelineId = query.pipelineId;
    if (query.stageId) where.stageId = query.stageId;
    if (query.status) where.status = query.status;
    if (query.customerId) where.customerId = query.customerId;
    if (query.ownerId) where.ownerId = query.ownerId;
    if (query.teamId) where.teamId = query.teamId;
    if (query.minValue !== undefined || query.maxValue !== undefined) {
      where.value = {
        ...(query.minValue !== undefined ? { gte: query.minValue } : {}),
        ...(query.maxValue !== undefined ? { lte: query.maxValue } : {}),
      };
    }
    if (query.expectedBefore) where.expectedCloseDate = { lte: query.expectedBefore };
    if (query.from || query.to) {
      where.createdAt = {
        ...(query.from ? { gte: query.from } : {}),
        ...(query.to ? { lte: query.to } : {}),
      };
    }
    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const sortable = ['createdAt', 'updatedAt', 'value', 'name', 'expectedCloseDate', 'probability'];
    const sortBy = sortable.includes(query.sortBy ?? '') ? query.sortBy! : 'createdAt';
    const [items, total] = await Promise.all([
      this.prisma.deal.findMany({
        where,
        include: DEAL_INCLUDE,
        orderBy: { [sortBy]: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.deal.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string, user?: AuthenticatedUser) {
    const deal = await this.prisma.deal.findFirst({
      where: { id, tenantId, ...(recordVisibilityWhere(user, 'Deal') as Prisma.DealWhereInput) },
      include: {
        ...DEAL_INCLUDE,
        history: { orderBy: { createdAt: 'desc' }, take: 50 },
        _count: { select: { activities: true, notes: true, documents: true, tasks: true } },
      },
    });
    if (!deal) throw new NotFoundException('Deal not found.');
    return deal;
  }

  private async validateRelations(tenantId: string, dto: Partial<CreateDealDto>) {
    let pipelineId = dto.pipelineId;
    if (dto.customerId) {
      const customer = await this.prisma.customer.findFirst({ where: { id: dto.customerId, tenantId } });
      if (!customer) throw new BadRequestException('Customer is invalid.');
    }
    if (dto.leadId) {
      const lead = await this.prisma.lead.findFirst({ where: { id: dto.leadId, tenantId } });
      if (!lead) throw new BadRequestException('Lead is invalid.');
    }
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
    if (dto.stageId) {
      const stage = await this.prisma.pipelineStage.findFirst({ where: { id: dto.stageId, tenantId } });
      if (!stage) throw new BadRequestException('Pipeline stage is invalid.');
      pipelineId = stage.pipelineId;
    }
    if (pipelineId) {
      const pipeline = await this.prisma.pipeline.findFirst({ where: { id: pipelineId, tenantId } });
      if (!pipeline) throw new BadRequestException('Pipeline is invalid.');
      if (dto.stageId) {
        const stage = await this.prisma.pipelineStage.findFirst({
          where: { id: dto.stageId, pipelineId: pipeline.id, tenantId },
        });
        if (!stage) throw new BadRequestException('Stage does not belong to the selected pipeline.');
      }
    }
  }

  async create(tenantId: string, actorId: string, dto: CreateDealDto) {
    await this.validateRelations(tenantId, dto);
    let stageId = dto.stageId;
    if (!stageId) {
      const stage = await this.prisma.pipelineStage.findFirst({
        where: { tenantId, pipelineId: dto.pipelineId },
        orderBy: { position: 'asc' },
      });
      if (!stage) throw new BadRequestException('Pipeline has no stages.');
      stageId = stage.id;
    }
    const stage = await this.prisma.pipelineStage.findFirstOrThrow({ where: { id: stageId, tenantId } });
    const deal = await this.prisma.$transaction(async (tx) => {
      const created = await tx.deal.create({
        data: {
          tenantId,
          name: dto.name,
          description: dto.description,
          pipelineId: stage.pipelineId,
          stageId,
          customerId: dto.customerId,
          leadId: dto.leadId,
          value: dto.value ?? 0,
          currency: dto.currency ?? 'USD',
          probability: dto.probability ?? stage.probability,
          expectedCloseDate: dto.expectedCloseDate ? new Date(dto.expectedCloseDate) : null,
          ownerId: dto.ownerId ?? actorId,
          teamId: dto.teamId,
          tags: { connect: (dto.tagIds ?? []).map((id) => ({ id })) },
        },
      });
      await tx.dealHistory.create({
        data: { tenantId, dealId: created.id, toStageId: stageId, toValue: created.value, changedById: actorId, note: 'Deal created' },
      });
      return created;
    });
    this.events.emit({
      type: 'deal.created',
      tenantId,
      entityType: 'Deal',
      entityId: deal.id,
      actorId,
      payload: { value: deal.value, stageId },
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Deal', entityId: deal.id });
    return this.findOne(tenantId, deal.id);
  }

  async update(tenantId: string, actorId: string, id: string, dto: UpdateDealDto, user?: AuthenticatedUser) {
    const existing = await this.findOne(tenantId, id, user) as { stageId: string; value: number };
    await this.validateRelations(tenantId, dto);
    const deal = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.deal.update({
        where: { id },
        data: {
          ...dto,
          expectedCloseDate: dto.expectedCloseDate ? new Date(dto.expectedCloseDate) : undefined,
          tags: dto.tagIds ? { set: dto.tagIds.map((tagId) => ({ id: tagId })) } : undefined,
          tagIds: undefined,
        } as Prisma.DealUpdateInput,
      });
      if (dto.stageId && dto.stageId !== existing.stageId) {
        await tx.dealHistory.create({
          data: {
            tenantId,
            dealId: id,
            fromStageId: existing.stageId,
            toStageId: dto.stageId,
            fromValue: existing.value,
            toValue: updated.value,
            changedById: actorId,
            note: 'Stage changed via update',
          },
        });
      }
      return updated;
    });
    this.events.emit({
      type: 'deal.updated',
      tenantId,
      entityType: 'Deal',
      entityId: id,
      actorId,
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Deal', entityId: id, changes: dto as unknown as Record<string, unknown> });
    return this.findOne(tenantId, id, user);
  }

  async moveStage(tenantId: string, actorId: string, id: string, dto: MoveStageDto, user?: AuthenticatedUser) {
    const existing = await this.findOne(tenantId, id, user) as { pipelineId: string; stageId: string; value: number; status: DealStatus };
    const stage = await this.prisma.pipelineStage.findFirst({
      where: { id: dto.stageId, tenantId, pipelineId: existing.pipelineId },
    });
    if (!stage) throw new BadRequestException('Stage does not belong to this deal pipeline.');

    let status: DealStatus = DealStatus.OPEN;
    if (stage.isClosed) status = stage.isWon ? DealStatus.WON : DealStatus.LOST;

    const deal = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.deal.update({
        where: { id },
        data: {
          stageId: stage.id,
          probability: stage.probability,
          status,
          ...(status !== DealStatus.OPEN ? { actualCloseDate: new Date() } : { actualCloseDate: null }),
        },
      });
      await tx.dealHistory.create({
        data: {
          tenantId,
          dealId: id,
          fromStageId: existing.stageId,
          toStageId: stage.id,
          fromValue: existing.value,
          toValue: updated.value,
          changedById: actorId,
          note: dto.note,
        },
      });
      return updated;
    });

    this.events.emit({
      type: 'deal.stage.changed',
      tenantId,
      entityType: 'Deal',
      entityId: id,
      actorId,
      payload: { fromStageId: existing.stageId, toStageId: stage.id, status },
    });
    if (status === DealStatus.WON) {
      this.events.emit({ type: 'deal.won', tenantId, entityType: 'Deal', entityId: id, actorId, payload: { value: deal.value } });
    }
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Deal', entityId: id, changes: { stageId: stage.id, status } });
    return this.findOne(tenantId, id, user);
  }

  async close(tenantId: string, actorId: string, id: string, won: boolean, note?: string, user?: AuthenticatedUser) {
    const deal = await this.findOne(tenantId, id, user) as { pipelineId: string };
    const stage = await this.prisma.pipelineStage.findFirst({
      where: { tenantId, pipelineId: deal.pipelineId, isClosed: true, isWon: won },
    });
    if (!stage) throw new BadRequestException(`This pipeline has no 'Closed ${won ? 'Won' : 'Lost'}' stage.`);
    return this.moveStage(tenantId, actorId, id, { stageId: stage.id, note: note ?? `Deal closed as ${won ? 'won' : 'lost'}` });
  }

  async assign(tenantId: string, actorId: string, id: string, dto: AssignDealDto, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    await this.validateRelations(tenantId, dto);
    const deal = await this.prisma.deal.update({
      where: { id },
      data: { ownerId: dto.ownerId, teamId: dto.teamId },
      include: DEAL_INCLUDE,
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Deal', entityId: id, changes: dto as unknown as Record<string, unknown> });
    return deal;
  }

  history(tenantId: string, id: string, user?: AuthenticatedUser) {
    return this.prisma.dealHistory.findMany({
      where: { tenantId, dealId: id },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async remove(tenantId: string, actorId: string, id: string, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    await this.prisma.deal.delete({ where: { id } });
    this.events.emit({ type: 'deal.deleted', tenantId, entityType: 'Deal', entityId: id, actorId });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Deal', entityId: id });
    return { deleted: true };
  }
}
