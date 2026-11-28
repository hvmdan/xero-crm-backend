import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { addVisibility, recordVisibilityWhere, relatedVisibilityWhere, visibleParentWhere } from '@/common/visibility/visibility.util';

import { ContactQueryDto, CreateContactDto, UpdateContactDto } from './dto/contacts.dto';

@Injectable()
export class ContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async assertCustomer(tenantId: string, customerId: string, user?: AuthenticatedUser) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, tenantId, ...(recordVisibilityWhere(user, 'Customer') as Prisma.CustomerWhereInput) },
    });
    if (!customer) throw new BadRequestException('Customer does not belong to this tenant.');
    return customer;
  }

  async findAll(tenantId: string, query: ContactQueryDto & { customerId?: string }, user?: AuthenticatedUser) {
    const where: Prisma.ContactWhereInput = { tenantId };
    addVisibility(where, relatedVisibilityWhere(user, ['customer']));
    if (query.customerId) where.customerId = query.customerId;
    if (query.search) {
      where.OR = [
        { firstName: { contains: query.search, mode: 'insensitive' } },
        { lastName: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const [items, total] = await Promise.all([
      this.prisma.contact.findMany({
        where,
        include: { customer: { select: { id: true, companyName: true, firstName: true, lastName: true } } },
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.contact.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string, user?: AuthenticatedUser) {
    const contact = await this.prisma.contact.findFirst({
      where: { id, tenantId, ...(relatedVisibilityWhere(user, ['customer']) as Prisma.ContactWhereInput) },
      include: { customer: { select: { id: true, companyName: true } } },
    });
    if (!contact) throw new NotFoundException('Contact not found.');
    return contact;
  }

  async findByCustomer(tenantId: string, customerId: string, user?: AuthenticatedUser) {
    await this.assertCustomer(tenantId, customerId, user);
    const where: Prisma.ContactWhereInput = { tenantId, customerId };
    addVisibility(where, relatedVisibilityWhere(user, ['customer']));
    return this.prisma.contact.findMany({
      where,
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    });
  }

  async create(tenantId: string, actorId: string, customerId: string, dto: CreateContactDto, user?: AuthenticatedUser) {
    await this.assertCustomer(tenantId, customerId, user);
    const contact = await this.prisma.$transaction(async (tx) => {
      if (dto.isPrimary) {
        await tx.contact.updateMany({ where: { tenantId, customerId, isPrimary: true }, data: { isPrimary: false } });
      }
      return tx.contact.create({
        data: {
          tenantId,
          customerId,
          firstName: dto.firstName,
          lastName: dto.lastName,
          email: dto.email,
          phone: dto.phone,
          jobTitle: dto.jobTitle,
          isPrimary: dto.isPrimary ?? false,
          notes: dto.notes,
        },
      });
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Contact', entityId: contact.id });
    return contact;
  }

  async update(tenantId: string, actorId: string, id: string, dto: UpdateContactDto, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    const contact = await this.prisma.$transaction(async (tx) => {
      if (dto.isPrimary) {
        const current = await tx.contact.findFirstOrThrow({ where: { id, tenantId } });
        await tx.contact.updateMany({
          where: { tenantId, customerId: current.customerId, isPrimary: true, id: { not: id } },
          data: { isPrimary: false },
        });
      }
      return tx.contact.update({ where: { id }, data: dto });
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Contact', entityId: id, changes: dto as unknown as Record<string, unknown> });
    return contact;
  }

  async remove(tenantId: string, actorId: string, id: string, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    await this.prisma.contact.delete({ where: { id } });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Contact', entityId: id });
    return { deleted: true };
  }
}
