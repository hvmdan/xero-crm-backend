import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { addVisibility, relatedVisibilityWhere, visibleParentWhere } from '@/common/visibility/visibility.util';

import { CreateNoteDto, NoteQueryDto, UpdateNoteDto } from './dto/notes.dto';

@Injectable()
export class NotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(tenantId: string, query: NoteQueryDto, user?: AuthenticatedUser) {
    const where: Prisma.NoteWhereInput = { tenantId };
    addVisibility(where, relatedVisibilityWhere(user, ['customer', 'lead', 'deal'], 'authorId'));
    if (query.customerId) where.customerId = query.customerId;
    if (query.leadId) where.leadId = query.leadId;
    if (query.dealId) where.dealId = query.dealId;
    if (query.search) where.content = { contains: query.search, mode: 'insensitive' };
    const [items, total] = await Promise.all([
      this.prisma.note.findMany({
        where,
        orderBy: [{ isPinned: 'desc' }, { createdAt: query.sortOrder }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.note.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string, user?: AuthenticatedUser) {
    const note = await this.prisma.note.findFirst({ where: { id, tenantId, ...(relatedVisibilityWhere(user, ['customer', 'lead', 'deal'], 'authorId') as Prisma.NoteWhereInput) } });
    if (!note) throw new NotFoundException('Note not found.');
    return note;
  }

  private async validateRelations(tenantId: string, dto: Partial<CreateNoteDto>, user?: AuthenticatedUser) {
    const associations: [string, string | undefined][] = [
      ['customer', dto.customerId],
      ['contact', dto.contactId],
      ['lead', dto.leadId],
      ['deal', dto.dealId],
    ];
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
  }

  async create(tenantId: string, actorId: string, dto: CreateNoteDto, user?: AuthenticatedUser) {
    await this.validateRelations(tenantId, dto, user);
    const note = await this.prisma.note.create({
      data: {
        tenantId,
        content: dto.content,
        authorId: actorId,
        isPinned: dto.isPinned ?? false,
        customerId: dto.customerId,
        contactId: dto.contactId,
        leadId: dto.leadId,
        dealId: dto.dealId,
      },
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Note', entityId: note.id });
    return note;
  }

  async update(tenantId: string, actorId: string, id: string, dto: UpdateNoteDto, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    await this.validateRelations(tenantId, dto, user);
    const note = await this.prisma.note.update({ where: { id }, data: dto });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Note', entityId: id });
    return note;
  }

  async remove(tenantId: string, actorId: string, id: string, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    await this.prisma.note.delete({ where: { id } });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Note', entityId: id });
    return { deleted: true };
  }
}
