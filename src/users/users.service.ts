import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EmailService } from '@/email/email.service';
import { hashToken, randomToken } from '@/common/utils/crypto.util';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { assertCanManagePrivilegedRoles } from '@/common/guards/privileged-role.util';
import { AssignRolesDto, AssignTeamsDto, CreateUserDto, SetStatusDto, UpdateProfileDto, UpdateUserDto, UserQueryDto } from './dto/users.dto';

const USER_SELECT = {
  id: true,
  tenantId: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
  avatarUrl: true,
  status: true,
  emailVerifiedAt: true,
  twoFactorEnabled: true,
  departmentId: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  roles: { select: { id: true, name: true } },
  teamMemberships: { select: { teamId: true, role: true, team: { select: { name: true } } } },
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
  ) {}

  async findAll(tenantId: string, query: UserQueryDto) {
    const where: Prisma.UserWhereInput = { tenantId };
    if (query.status) where.status = query.status;
    if (query.departmentId) where.departmentId = query.departmentId;
    if (query.teamId) where.teamMemberships = { some: { teamId: query.teamId } };
    if (query.role) where.roles = { some: { name: query.role } };
    if (query.search) {
      where.OR = [
        { firstName: { contains: query.search, mode: 'insensitive' } },
        { lastName: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const sortable = ['createdAt', 'email', 'firstName', 'lastName', 'lastLoginAt'];
    const sortBy = sortable.includes(query.sortBy ?? '') ? query.sortBy! : 'createdAt';
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: USER_SELECT,
        orderBy: { [sortBy]: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, tenantId },
      select: USER_SELECT,
    });
    if (!user) throw new NotFoundException('User not found.');
    return user;
  }

  async create(tenantId: string, actorId: string, actorRoles: string[], dto: CreateUserDto) {
    const email = dto.email.toLowerCase();
    const exists = await this.prisma.user.findFirst({ where: { tenantId, email } });
    if (exists) throw new ConflictException('A user with this email already exists in this tenant.');

    const { roleNames } = await this.validateRelations(
      tenantId,
      dto.roleIds,
      dto.teamIds,
      dto.departmentId,
    );
    assertCanManagePrivilegedRoles(actorRoles, roleNames);
    const passwordHash = await bcrypt.hash(dto.password, this.config.get<number>('auth.bcryptRounds') ?? 12);

    const verificationToken = randomToken(32);
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          tenantId,
          email,
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          phone: dto.phone,
          status: 'ACTIVE',
          departmentId: dto.departmentId,
          roles: { connect: (dto.roleIds ?? []).map((id) => ({ id })) },
          teamMemberships: {
            create: (dto.teamIds ?? []).map((teamId) => ({ tenantId, teamId, role: 'MEMBER' })),
          },
        },
        select: USER_SELECT,
      });
      await tx.emailVerificationToken.create({
        data: {
          tenantId,
          userId: created.id,
          tokenHash: hashToken(verificationToken),
          expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
        },
      });
      return created;
    });
    await this.email.enqueue(tenantId, {
      to: email,
      subject: 'Your CRM account is ready',
      html: `<p>Hello ${dto.firstName},</p><p>An account was created for you. Verify your email: <a href="${this.config.get<string>('app.frontendUrl')}/verify-email?token=${verificationToken}">Verify email</a></p>`,
    }, actorId);
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'User', entityId: user.id });
    return user;
  }

  private async validateRelations(
    tenantId: string,
    roleIds?: string[],
    teamIds?: string[],
    departmentId?: string,
  ): Promise<{ roleNames: string[] }> {
    let roleNames: string[] = [];
    if (roleIds?.length) {
      const roles = await this.prisma.role.findMany({
        where: { id: { in: roleIds }, tenantId },
        select: { name: true },
      });
      if (roles.length !== roleIds.length) {
        throw new BadRequestException('One or more roles are invalid.');
      }
      roleNames = roles.map((role) => role.name);
    }
    if (teamIds?.length) {
      const count = await this.prisma.team.count({ where: { id: { in: teamIds }, tenantId } });
      if (count !== teamIds.length) throw new BadRequestException('One or more teams are invalid.');
    }
    if (departmentId) {
      const department = await this.prisma.department.findFirst({ where: { id: departmentId, tenantId } });
      if (!department) throw new BadRequestException('Department is invalid.');
    }
    return { roleNames };
  }

  async update(tenantId: string, actorId: string, actorRoles: string[], id: string, dto: UpdateUserDto) {
    const target = await this.findOne(tenantId, id);
    if (dto.email) dto.email = dto.email.toLowerCase();
    const { roleNames } = await this.validateRelations(
      tenantId,
      dto.roleIds,
      dto.teamIds,
      dto.departmentId,
    );
    const targetRoleNames = [
      ...new Set([
        ...(target.roles ?? []).map((role) => role.name),
        ...roleNames,
      ]),
    ];
    assertCanManagePrivilegedRoles(actorRoles, targetRoleNames);

    const user = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: {
          ...(dto.email ? { email: dto.email } : {}),
          ...(dto.firstName ? { firstName: dto.firstName } : {}),
          ...(dto.lastName ? { lastName: dto.lastName } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.departmentId !== undefined ? { departmentId: dto.departmentId } : {}),
          ...(dto.roleIds
            ? { roles: { set: dto.roleIds.map((roleId) => ({ id: roleId })) } }
            : {}),
        },
        select: USER_SELECT,
      });
      if (dto.teamIds) {
        await tx.teamMember.deleteMany({ where: { tenantId, userId: id } });
        await tx.teamMember.createMany({
          data: dto.teamIds.map((teamId) => ({ tenantId, teamId, userId: id, role: 'MEMBER' })),
        });
      }
      return updated;
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'User', entityId: id, changes: dto as unknown as Record<string, unknown> });
    return user;
  }

  async updateProfile(tenantId: string, userId: string, dto: UpdateProfileDto) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('User not found.');
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: dto,
      select: USER_SELECT,
    });
    await this.audit.record({
      tenantId,
      actorId: userId,
      action: 'UPDATE',
      entityType: 'User',
      entityId: userId,
      changes: dto as unknown as Record<string, unknown>,
    });
    return updated;
  }

  async setStatus(tenantId: string, actorId: string, actorRoles: string[], id: string, dto: SetStatusDto) {
    const target = await this.findOne(tenantId, id);
    assertCanManagePrivilegedRoles(
      actorRoles,
      (target.roles ?? []).map((role) => role.name),
    );
    if (id === actorId && dto.status !== UserStatus.ACTIVE) {
      throw new BadRequestException('You cannot deactivate your own account.');
    }
    const user = await this.prisma.user.update({
      where: { id },
      data: { status: dto.status },
      select: USER_SELECT,
    });
    if (dto.status !== UserStatus.ACTIVE) {
      await this.prisma.refreshToken.updateMany({
        where: { tenantId, userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.prisma.session.updateMany({
        where: { tenantId, userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'User', entityId: id, changes: { status: dto.status } });
    return user;
  }

  async assignRoles(tenantId: string, actorId: string, actorRoles: string[], id: string, dto: AssignRolesDto) {
    const target = await this.findOne(tenantId, id);
    const { roleNames } = await this.validateRelations(tenantId, dto.roleIds);
    assertCanManagePrivilegedRoles(actorRoles, [
      ...new Set([
        ...(target.roles ?? []).map((role) => role.name),
        ...roleNames,
      ]),
    ]);
    const user = await this.prisma.user.update({
      where: { id },
      data: { roles: { set: dto.roleIds.map((roleId) => ({ id: roleId })) } },
      select: USER_SELECT,
    });
    await this.audit.record({ tenantId, actorId, action: 'ROLE_ASSIGN', entityType: 'User', entityId: id, changes: { roleIds: dto.roleIds } });
    return user;
  }

  async assignTeams(tenantId: string, actorId: string, id: string, dto: AssignTeamsDto) {
    await this.findOne(tenantId, id);
    await this.validateRelations(tenantId, undefined, dto.teamIds);
    const user = await this.prisma.$transaction(async (tx) => {
      await tx.teamMember.deleteMany({ where: { tenantId, userId: id } });
      if (dto.teamIds.length) {
        await tx.teamMember.createMany({
          data: dto.teamIds.map((teamId) => ({ tenantId, teamId, userId: id, role: 'MEMBER' })),
        });
      }
      return tx.user.findFirstOrThrow({ where: { id, tenantId }, select: USER_SELECT });
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'User', entityId: id, changes: { teamIds: dto.teamIds } });
    return user;
  }

  async remove(tenantId: string, actorId: string, actorRoles: string[], id: string) {
    if (id === actorId) throw new BadRequestException('You cannot delete your own account.');
    const user = await this.findOne(tenantId, id);
    assertCanManagePrivilegedRoles(
      actorRoles,
      (user.roles ?? []).map((role) => role.name),
    );
    await this.prisma.user.delete({ where: { id } });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'User', entityId: id });
    return { deleted: true, id: user.id };
  }
}
