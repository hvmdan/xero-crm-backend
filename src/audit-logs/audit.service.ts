import { Injectable, Logger } from '@nestjs/common';
import { AuditAction, Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { buildPaginatedResult, PaginationQueryDto } from '@/common/dto/pagination.dto';

export interface AuditEntryInput {
  tenantId: string;
  actorId?: string;
  actorType?: string;
  action: AuditAction;
  entityType: string;
  entityId?: string;
  changes?: Record<string, unknown>;
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Audit failures are logged but must not break the business operation.
   * They are never silently discarded.
   */
  async record(entry: AuditEntryInput): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          tenantId: entry.tenantId,
          actorId: entry.actorId,
          actorType: entry.actorType ?? 'USER',
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId,
          changes: entry.changes as Prisma.InputJsonValue,
          ip: entry.ip,
          userAgent: entry.userAgent?.slice(0, 500),
        },
      });
    } catch (error) {
      this.logger.error(
        `Failed to write audit log for ${entry.entityType}/${entry.entityId ?? '-'}: ${(error as Error).message}`,
      );
    }
  }

  async findAll(
    tenantId: string,
    query: PaginationQueryDto & { action?: AuditAction; entityType?: string; actorId?: string },
  ) {
    const where: Prisma.AuditLogWhereInput = {
      tenantId,
      ...(query.action ? { action: query.action } : {}),
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
    };
    const sortBy = ['createdAt', 'action', 'entityType'].includes(query.sortBy ?? '')
      ? query.sortBy!
      : 'createdAt';
    const [total, items] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: { [sortBy]: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }
}
