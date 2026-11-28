import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Document, Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { addVisibility, recordVisibilityWhere, relatedVisibilityWhere, visibleParentWhere } from '@/common/visibility/visibility.util';

import { FileQueryDto, UploadFileDto } from './dto/files.dto';
import { STORAGE_PROVIDER, StorageProvider } from './storage.provider';
import { ALLOWED_MIME_TYPES, detectMimeType, extensionForMime } from './mime-detection';

@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  private async assertEntity(tenantId: string, dto: UploadFileDto, user?: AuthenticatedUser) {
    if (!dto.entityId) return;
    let found: { id: string } | null = null;
    switch (dto.entityType) {
      case 'customer':
        found = await this.prisma.customer.findFirst({ where: { id: dto.entityId, tenantId, ...visibleParentWhere(user, dto.entityType) }, select: { id: true } });
        break;
      case 'contact':
        found = await this.prisma.contact.findFirst({ where: { id: dto.entityId, tenantId, ...visibleParentWhere(user, dto.entityType) }, select: { id: true } });
        break;
      case 'lead':
        found = await this.prisma.lead.findFirst({ where: { id: dto.entityId, tenantId, ...visibleParentWhere(user, dto.entityType) }, select: { id: true } });
        break;
      case 'deal':
        found = await this.prisma.deal.findFirst({ where: { id: dto.entityId, tenantId, ...visibleParentWhere(user, dto.entityType) }, select: { id: true } });
        break;
    }
    if (!found) throw new BadRequestException('Document entity is invalid.');
  }

  async upload(tenantId: string, actorId: string, file: Express.Multer.File, dto: UploadFileDto, user?: AuthenticatedUser) {
    if (!file) throw new BadRequestException('A file is required.');
    const detectedMime = detectMimeType(file.buffer, file.mimetype);
    if (!detectedMime || !ALLOWED_MIME_TYPES.has(detectedMime)) {
      throw new BadRequestException(`Unsupported or mismatched file type: ${file.mimetype}`);
    }
    const maxSize = this.config.get<number>('storage.maxFileSize') ?? 10485760;
    if (file.size > maxSize) throw new BadRequestException('File exceeds the maximum allowed size.');
    await this.assertEntity(tenantId, dto, user);

    // Storage keys use a server-derived extension, never the client filename.
    const safeFile: Express.Multer.File = {
      ...file,
      originalname: `upload${extensionForMime(detectedMime)}`,
    };
    const stored = await this.storage.save(tenantId, safeFile);
    let document: Document;
    try {
      document = await this.prisma.document.create({
        data: {
          tenantId,
          name: file.originalname,
          originalName: file.originalname,
          mimeType: detectedMime,
          size: stored.size,
          storageKey: stored.storageKey,
          storageProvider: this.config.get<string>('storage.driver') ?? 'local',
          checksum: stored.checksum,
          uploadedById: actorId,
          customerId: dto.entityType === 'customer' ? dto.entityId : null,
          contactId: dto.entityType === 'contact' ? dto.entityId : null,
          leadId: dto.entityType === 'lead' ? dto.entityId : null,
          dealId: dto.entityType === 'deal' ? dto.entityId : null,
        },
      });
    } catch (error) {
      // Do not leave an unreferenced blob behind when metadata persistence fails.
      await this.storage.delete(stored.storageKey);
      throw error;
    }
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Document', entityId: document.id });
    return document;
  }

  async findAll(tenantId: string, query: FileQueryDto, user?: AuthenticatedUser) {
    const where: Prisma.DocumentWhereInput = { tenantId };
    addVisibility(where, relatedVisibilityWhere(user, ['customer', 'contact', 'lead', 'deal'], 'uploadedById'));
    if (query.entityType === 'customer' && query.entityId) where.customerId = query.entityId;
    if (query.entityType === 'contact' && query.entityId) where.contactId = query.entityId;
    if (query.entityType === 'lead' && query.entityId) where.leadId = query.entityId;
    if (query.entityType === 'deal' && query.entityId) where.dealId = query.entityId;
    if (query.search) where.name = { contains: query.search, mode: 'insensitive' };
    const [items, total] = await Promise.all([
      this.prisma.document.findMany({
        where,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.document.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string, user?: AuthenticatedUser) {
    const document = await this.prisma.document.findFirst({ where: { id, tenantId, ...(relatedVisibilityWhere(user, ['customer', 'contact', 'lead', 'deal'], 'uploadedById') as Prisma.DocumentWhereInput) } });
    if (!document) throw new NotFoundException('Document not found.');
    return document;
  }

  async download(tenantId: string, id: string, user?: AuthenticatedUser): Promise<{ document: Awaited<ReturnType<FilesService['findOne']>>; buffer: Buffer }> {
    const document = await this.findOne(tenantId, id, user);
    const buffer = await this.storage.read(document.storageKey);
    return { document, buffer };
  }

  async remove(tenantId: string, actorId: string, id: string, user?: AuthenticatedUser) {
    const document = await this.findOne(tenantId, id, user);
    // Remove metadata first: a failed database delete must not leave a live
    // record pointing at a blob that no longer exists.
    await this.prisma.document.delete({ where: { id } });
    await this.storage.delete(document.storageKey);
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Document', entityId: id });
    return { deleted: true };
  }
}
