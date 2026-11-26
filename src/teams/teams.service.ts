import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TeamRole } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { AddMemberDto, CreateTeamDto, TeamQueryDto, UpdateTeamDto } from './dto/teams.dto';

@Injectable()
export class TeamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(tenantId: string, query: TeamQueryDto) {
    const where: Prisma.TeamWhereInput = {
      tenantId,
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.team.findMany({
        where,
        include: { _count: { select: { members: true, customers: true, leads: true, deals: true } } },
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.team.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string) {
    const team = await this.prisma.team.findFirst({
      where: { id, tenantId },
      include: {
        members: {
          select: { role: true, joinedAt: true, user: { select: { id: true, email: true, firstName: true, lastName: true, status: true } } },
        },
      },
    });
    if (!team) throw new NotFoundException('Team not found.');
    return team;
  }

  async create(tenantId: string, actorId: string, dto: CreateTeamDto) {
    const exists = await this.prisma.team.findFirst({ where: { tenantId, name: dto.name } });
    if (exists) throw new ConflictException('A team with this name already exists.');
    const memberIds = dto.memberIds ?? [];
    if (memberIds.length) {
      const count = await this.prisma.user.count({ where: { id: { in: memberIds }, tenantId } });
      if (count !== memberIds.length) throw new BadRequestException('One or more users are invalid.');
    }
    const team = await this.prisma.$transaction(async (tx) => {
      const created = await tx.team.create({
        data: {
          tenantId,
          name: dto.name,
          description: dto.description,
          members: {
            create: memberIds.map((userId) => ({ tenantId, userId, role: TeamRole.MEMBER })),
          },
        },
      });
      return created;
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Team', entityId: team.id });
    return this.findOne(tenantId, team.id);
  }

  async update(tenantId: string, actorId: string, id: string, dto: UpdateTeamDto) {
    await this.findOne(tenantId, id);
    const team = await this.prisma.team.update({
      where: { id },
      data: { name: dto.name, description: dto.description },
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Team', entityId: id, changes: dto as unknown as Record<string, unknown> });
    return team;
  }

  async addMember(tenantId: string, actorId: string, id: string, dto: AddMemberDto) {
    await this.findOne(tenantId, id);
    const user = await this.prisma.user.findFirst({ where: { id: dto.userId, tenantId } });
    if (!user) throw new BadRequestException('User does not belong to this tenant.');
    const membership = await this.prisma.teamMember.upsert({
      where: { teamId_userId: { teamId: id, userId: dto.userId } },
      update: { role: dto.role ?? TeamRole.MEMBER },
      create: { tenantId, teamId: id, userId: dto.userId, role: dto.role ?? TeamRole.MEMBER },
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Team', entityId: id, changes: { userId: dto.userId } });
    return membership;
  }

  async removeMember(tenantId: string, actorId: string, id: string, userId: string) {
    await this.findOne(tenantId, id);
    await this.prisma.teamMember.deleteMany({ where: { tenantId, teamId: id, userId } });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Team', entityId: id, changes: { removedUserId: userId } });
    return { removed: true };
  }

  async remove(tenantId: string, actorId: string, id: string) {
    await this.findOne(tenantId, id);
    await this.prisma.team.delete({ where: { id } });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Team', entityId: id });
    return { deleted: true };
  }
}
