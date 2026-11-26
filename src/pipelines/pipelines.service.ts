import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EventBusService } from '@/common/events/event-bus.service';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { CreatePipelineDto, CreateStageDto, PipelineQueryDto, ReorderStagesDto, UpdatePipelineDto, UpdateStageDto } from './dto/pipelines.dto';

const DEFAULT_STAGES = [
  { name: 'Prospecting', probability: 10 },
  { name: 'Qualification', probability: 25 },
  { name: 'Proposal', probability: 50 },
  { name: 'Negotiation', probability: 75 },
  { name: 'Closed Won', probability: 100, isClosed: true, isWon: true },
  { name: 'Closed Lost', probability: 0, isClosed: true, isWon: false },
];

@Injectable()
export class PipelinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBusService,
  ) {}

  async findAll(tenantId: string, query: PipelineQueryDto) {
    const where: Prisma.PipelineWhereInput = {
      tenantId,
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.pipeline.findMany({
        where,
        include: { stages: { orderBy: { position: 'asc' } }, _count: { select: { deals: true } } },
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.pipeline.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string) {
    const pipeline = await this.prisma.pipeline.findFirst({
      where: { id, tenantId },
      include: { stages: { orderBy: { position: 'asc' } } },
    });
    if (!pipeline) throw new NotFoundException('Pipeline not found.');
    return pipeline;
  }

  async create(tenantId: string, actorId: string, dto: CreatePipelineDto) {
    const exists = await this.prisma.pipeline.findFirst({ where: { tenantId, name: dto.name } });
    if (exists) throw new ConflictException('A pipeline with this name already exists.');
    const stages = dto.stages?.length ? dto.stages : DEFAULT_STAGES;
    const pipeline = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.pipeline.updateMany({ where: { tenantId, isDefault: true }, data: { isDefault: false } });
      }
      return tx.pipeline.create({
        data: {
          tenantId,
          name: dto.name,
          description: dto.description,
          isDefault: dto.isDefault ?? false,
          stages: {
            create: stages.map((stage, index) => ({
              tenantId,
              name: stage.name,
              position: index,
              probability: stage.probability ?? 0,
              color: stage.color,
              isClosed: stage.isClosed ?? false,
              isWon: stage.isWon ?? false,
            })),
          },
        },
        include: { stages: { orderBy: { position: 'asc' } } },
      });
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Pipeline', entityId: pipeline.id });
    return pipeline;
  }

  async update(tenantId: string, actorId: string, id: string, dto: UpdatePipelineDto) {
    await this.findOne(tenantId, id);
    const pipeline = await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.pipeline.updateMany({ where: { tenantId, isDefault: true, id: { not: id } }, data: { isDefault: false } });
      }
      return tx.pipeline.update({
        where: { id },
        data: { name: dto.name, description: dto.description, isDefault: dto.isDefault },
      });
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Pipeline', entityId: id });
    return pipeline;
  }

  async setDefault(tenantId: string, actorId: string, id: string) {
    await this.findOne(tenantId, id);
    await this.prisma.$transaction([
      this.prisma.pipeline.updateMany({ where: { tenantId, isDefault: true }, data: { isDefault: false } }),
      this.prisma.pipeline.update({ where: { id }, data: { isDefault: true } }),
    ]);
    return { isDefault: true };
  }

  async remove(tenantId: string, actorId: string, id: string) {
    const pipeline = await this.findOne(tenantId, id);
    const deals = await this.prisma.deal.count({ where: { tenantId, pipelineId: id } });
    if (deals) throw new BadRequestException('Move or delete the deals in this pipeline first.');
    await this.prisma.pipeline.delete({ where: { id } });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Pipeline', entityId: id });
    return { deleted: true, name: pipeline.name };
  }

  private async assertStageOwner(tenantId: string, stageId: string) {
    const stage = await this.prisma.pipelineStage.findFirst({ where: { id: stageId, tenantId } });
    if (!stage) throw new BadRequestException('Pipeline stage is invalid.');
    return stage;
  }

  async createStage(tenantId: string, actorId: string, pipelineId: string, dto: CreateStageDto) {
    const pipeline = await this.findOne(tenantId, pipelineId);
    const position = dto.position ?? pipeline.stages.length;
    const stage = await this.prisma.$transaction(async (tx) => {
      await tx.pipelineStage.updateMany({
        where: { tenantId, pipelineId, position: { gte: position } },
        data: { position: { increment: 1 } },
      });
      return tx.pipelineStage.create({
        data: {
          tenantId,
          pipelineId,
          name: dto.name,
          position,
          probability: dto.probability ?? 0,
          color: dto.color,
          isClosed: dto.isClosed ?? false,
          isWon: dto.isWon ?? false,
        },
      });
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'PipelineStage', entityId: stage.id });
    return stage;
  }

  async updateStage(tenantId: string, actorId: string, pipelineId: string, stageId: string, dto: UpdateStageDto) {
    await this.findOne(tenantId, pipelineId);
    const stage = await this.assertStageOwner(tenantId, stageId);
    if (stage.pipelineId !== pipelineId) throw new BadRequestException('Stage does not belong to this pipeline.');
    const updated = await this.prisma.pipelineStage.update({ where: { id: stageId }, data: dto });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'PipelineStage', entityId: stageId });
    return updated;
  }

  async removeStage(tenantId: string, actorId: string, pipelineId: string, stageId: string) {
    await this.findOne(tenantId, pipelineId);
    const stage = await this.assertStageOwner(tenantId, stageId);
    if (stage.pipelineId !== pipelineId) throw new BadRequestException('Stage does not belong to this pipeline.');
    const deals = await this.prisma.deal.count({ where: { tenantId, stageId } });
    if (deals) throw new BadRequestException('Move the deals out of this stage before deleting it.');
    await this.prisma.pipelineStage.delete({ where: { id: stageId } });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'PipelineStage', entityId: stageId });
    return { deleted: true };
  }

  async reorderStages(tenantId: string, actorId: string, pipelineId: string, dto: ReorderStagesDto) {
    const pipeline = await this.findOne(tenantId, pipelineId);
    const validIds = new Set(pipeline.stages.map((stage) => stage.id));
    if (dto.stageIds.length !== validIds.size || !dto.stageIds.every((id) => validIds.has(id))) {
      throw new BadRequestException('stageIds must contain every stage of this pipeline exactly once.');
    }
    await this.prisma.$transaction(
      dto.stageIds.map((id, position) =>
        this.prisma.pipelineStage.update({ where: { id }, data: { position } }),
      ),
    );
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Pipeline', entityId: pipelineId, changes: { stageIds: dto.stageIds } });
    return this.findOne(tenantId, pipelineId);
  }
}
