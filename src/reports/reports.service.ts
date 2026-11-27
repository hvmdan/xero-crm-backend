import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Job } from 'bullmq';
import {
  CustomerStatus,
  DealStatus,
  LeadStatus,
  Prisma,
  ReportFormat,
  ReportStatus,
  ReportType,
  TaskStatus,
} from '@prisma/client';
import * as ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { PrismaService } from '@/prisma/prisma.service';
import { QueueService } from '@/queue/queue.service';
import { JOBS, QUEUES } from '@/queue/queue.constants';
import { AuditService } from '@/audit-logs/audit.service';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { isAdministrator } from '@/common/guards/privileged-role.util';
import { recordVisibilityWhere, relatedVisibilityWhere, reportVisibilityWhere } from '@/common/visibility/visibility.util';
import { STORAGE_PROVIDER, StorageProvider } from '@/files/storage.provider';
import { CreateReportDto, ReportQueryDto, UpdateReportDto } from './dto/reports.dto';

export interface ReportJobData {
  tenantId: string;
  reportId: string;
}

type Row = Record<string, unknown>;

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  private visibilitySnapshot(user?: AuthenticatedUser): Record<string, unknown> | undefined {
    if (!user || user.visibilityMode !== 'TEAM' || isAdministrator(user.roles)) return undefined;
    return { mode: 'TEAM', userId: user.id, teamIds: user.teamIds };
  }

  async create(tenantId: string, actorId: string, dto: CreateReportDto, user?: AuthenticatedUser) {
    const snapshot = this.visibilitySnapshot(user);
    const report = await this.prisma.report.create({
      data: {
        tenantId,
        name: dto.name,
        type: dto.type,
        format: dto.format,
        filters: { ...(dto.filters ?? {}), ...(snapshot ? { __visibility: snapshot } : {}) } as Prisma.InputJsonValue,
        status: ReportStatus.PENDING,
        generatedById: actorId,
      },
    });
    await this.queue.add(QUEUES.REPORTS, JOBS.GENERATE_REPORT, {
      tenantId,
      reportId: report.id,
    } as ReportJobData);
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Report', entityId: report.id });
    return report;
  }

  async findAll(tenantId: string, query: ReportQueryDto, user?: AuthenticatedUser) {
    const where: Prisma.ReportWhereInput = {
      tenantId,
      ...(query.type ? { type: query.type } : {}),
      ...(reportVisibilityWhere(user) as Prisma.ReportWhereInput),
    };
    const [items, total] = await Promise.all([
      this.prisma.report.findMany({
        where,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.report.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string, user?: AuthenticatedUser) {
    const report = await this.prisma.report.findFirst({
      where: { id, tenantId, ...(reportVisibilityWhere(user) as Prisma.ReportWhereInput) },
    });
    if (!report) throw new NotFoundException('Report not found.');
    return report;
  }

  /** Update report metadata; completed/failed reports are re-queued with the new filters. */
  async update(tenantId: string, actorId: string, id: string, dto: UpdateReportDto, user?: AuthenticatedUser) {
    const report = await this.findOne(tenantId, id, user);
    if (report.fileKey) await this.storage.delete(report.fileKey);
    const regenerate = report.status === ReportStatus.COMPLETED || report.status === ReportStatus.FAILED;
    const updated = await this.prisma.report.update({
      where: { id },
      data: {
        ...(dto.name ? { name: dto.name } : {}),
        ...(dto.type ? { type: dto.type } : {}),
        ...(dto.format ? { format: dto.format } : {}),
        ...(dto.filters ? { filters: dto.filters as Prisma.InputJsonValue } : {}),
        ...(regenerate
          ? { status: ReportStatus.PENDING, fileKey: null, fileUrl: null, error: null, completedAt: null }
          : {}),
      },
    });
    if (regenerate) {
      await this.queue.add(QUEUES.REPORTS, JOBS.GENERATE_REPORT, {
        tenantId,
        reportId: id,
      } as ReportJobData);
    }
    await this.audit.record({
      tenantId,
      actorId,
      action: 'UPDATE',
      entityType: 'Report',
      entityId: id,
      changes: dto as unknown as Record<string, unknown>,
    });
    return updated;
  }

  /** BullMQ worker handler. */
  async processReport(job: Job<ReportJobData>): Promise<void> {
    const { tenantId, reportId } = job.data;
    const report = await this.prisma.report.findFirst({ where: { id: reportId, tenantId } });
    if (!report || report.status === ReportStatus.COMPLETED) return;
    await this.prisma.report.update({
      where: { id: reportId },
      data: { status: ReportStatus.PROCESSING, startedAt: new Date(), error: null },
    });
    try {
      const filters = (report.filters ?? {}) as {
        from?: string;
        to?: string;
        ownerId?: string;
        teamId?: string;
        status?: string;
      };
      const rows = await this.fetchData(tenantId, report.type, filters);
      const buffer = await this.render(report.format, report.name, rows);
      const extension = report.format === ReportFormat.PDF ? 'pdf' : report.format === ReportFormat.CSV ? 'csv' : 'xlsx';
      const mimetype =
        report.format === ReportFormat.PDF
          ? 'application/pdf'
          : report.format === ReportFormat.CSV
            ? 'text/csv'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      const fakeFile = {
        buffer,
        size: buffer.length,
        originalname: `${report.name.replace(/[^a-z0-9_-]/gi, '_')}.${extension}`,
        mimetype,
        fieldname: 'file',
        encoding: '7bit',
      } as unknown as Express.Multer.File;
      const stored = await this.storage.save(tenantId, fakeFile);
      await this.prisma.report.update({
        where: { id: reportId },
        data: {
          status: ReportStatus.COMPLETED,
          fileKey: stored.storageKey,
          fileUrl: `/api/v1/reports/${reportId}/download`,
          recordCount: rows.length,
          completedAt: new Date(),
        },
      });
    } catch (error) {
      const err = error as Error;
      await this.prisma.report.update({
        where: { id: reportId },
        data: { status: ReportStatus.FAILED, error: err.message.slice(0, 1000), completedAt: new Date() },
      });
      throw err;
    }
  }

  private dateWhere(filters: { from?: string; to?: string }): { createdAt?: Prisma.DateTimeFilter } {
    if (!filters.from && !filters.to) return {};
    return {
      createdAt: {
        ...(filters.from ? { gte: new Date(filters.from) } : {}),
        ...(filters.to ? { lte: new Date(filters.to) } : {}),
      },
    };
  }

  private serialize(row: Record<string, unknown>): Row {
    return Object.fromEntries(
      Object.entries(row).map(([key, value]) => [
        key,
        value instanceof Date ? value.toISOString() : value === null || value === undefined ? '' : value,
      ]),
    );
  }

  private enumFilter(values: Record<string, string>, value: string | undefined, label: string): string | undefined {
    if (!value) return undefined;
    if (!Object.values(values).includes(value)) {
      throw new BadRequestException(`Invalid ${label} filter: ${value}`);
    }
    return value;
  }

  private async fetchData(
    tenantId: string,
    type: ReportType,
    filters: {
      from?: string;
      to?: string;
      ownerId?: string;
      teamId?: string;
      status?: string;
      entity?: 'deal' | 'lead' | 'customer' | 'task';
      __visibility?: { mode: string; userId: string; teamIds: string[] };
    },
  ): Promise<Row[]> {
    const dates = this.dateWhere(filters);
    const entity = type === ReportType.CUSTOM ? filters.entity : undefined;
    if (type === ReportType.CUSTOM && !entity) {
      throw new BadRequestException('filters.entity is required for CUSTOM reports.');
    }
    const entityKind: 'deal' | 'lead' | 'customer' | 'task' =
      entity ??
      (type === ReportType.LEAD_CONVERSION
        ? 'lead'
        : type === ReportType.CUSTOMER_ACQUISITION
          ? 'customer'
          : type === ReportType.TASKS
            ? 'task'
            : 'deal');

    const statusEnums = {
      deal: DealStatus,
      lead: LeadStatus,
      customer: CustomerStatus,
      task: TaskStatus,
    } as const;
    const status = this.enumFilter(statusEnums[entityKind], filters.status, `${entityKind} status`);
    const snapshot = filters.__visibility;
    const visibilityUser = snapshot
      ? ({
          id: snapshot.userId,
          teamIds: snapshot.teamIds,
          visibilityMode: 'TEAM',
          roles: [],
        } as unknown as AuthenticatedUser)
      : undefined;
    const ownedEntity = entityKind === 'deal' ? 'Deal' : entityKind === 'lead' ? 'Lead' : 'Customer';
    const visibility = recordVisibilityWhere(visibilityUser, ownedEntity);
    const commonWhere = {
      tenantId,
      ...dates,
      ...(filters.teamId && entityKind !== 'task' ? { teamId: filters.teamId } : {}),
      ...(status ? { status: status as never } : {}),
    };
    const dealWhere = {
      ...commonWhere,
      ...(filters.ownerId ? { ownerId: filters.ownerId } : {}),
    };
    const leadWhere = { ...dealWhere };
    const customerWhere = { ...dealWhere };
    if (Object.keys(visibility).length) {
      (dealWhere as Record<string, unknown>).AND = [visibility];
      (leadWhere as Record<string, unknown>).AND = [visibility];
      (customerWhere as Record<string, unknown>).AND = [visibility];
    }
    const taskVisibility = relatedVisibilityWhere(visibilityUser, ['customer', 'lead', 'deal'], 'assigneeId');
    const taskWhere = {
      ...commonWhere,
      ...(filters.ownerId ? { assigneeId: filters.ownerId } : {}),
      ...(filters.teamId
        ? { assignee: { teamMemberships: { some: { teamId: filters.teamId } } } }
        : {}),
    };
    switch (entityKind) {
      case 'deal': {
        const rows = await this.prisma.deal.findMany({
          where: dealWhere,
          select: {
            name: true,
            value: true,
            currency: true,
            status: true,
            probability: true,
            expectedCloseDate: true,
            actualCloseDate: true,
            createdAt: true,
            owner: { select: { firstName: true, lastName: true } },
            stage: { select: { name: true } },
            pipeline: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 100000,
        });
        return rows.map((row) =>
          this.serialize({
            name: row.name,
            pipeline: row.pipeline.name,
            stage: row.stage.name,
            owner: `${row.owner?.firstName ?? ''} ${row.owner?.lastName ?? ''}`.trim(),
            value: row.value,
            currency: row.currency,
            probability: row.probability,
            status: row.status,
            expectedCloseDate: row.expectedCloseDate,
            actualCloseDate: row.actualCloseDate,
            createdAt: row.createdAt,
          }),
        );
      }
      case 'lead': {
        const rows = await this.prisma.lead.findMany({
          where: leadWhere,
          select: {
            firstName: true,
            lastName: true,
            email: true,
            company: true,
            source: true,
            status: true,
            score: true,
            convertedAt: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 100000,
        });
        return rows.map((row) => this.serialize(row));
      }
      case 'customer': {
        const rows = await this.prisma.customer.findMany({
          where: customerWhere,
          select: {
            companyName: true,
            firstName: true,
            lastName: true,
            email: true,
            source: true,
            status: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 100000,
        });
        return rows.map((row) => this.serialize(row));
      }
      case 'task': {
        if (Object.keys(taskVisibility).length) (taskWhere as Record<string, unknown>).AND = [taskVisibility];
        const rows = await this.prisma.task.findMany({
          where: taskWhere,
          select: { title: true, status: true, priority: true, dueAt: true, completedAt: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 100000,
        });
        return rows.map((row) => this.serialize(row));
      }
      default:
        throw new BadRequestException(`Unsupported report type: ${String(type)}`);
    }
  }

  private async render(format: ReportFormat, name: string, rows: Row[]): Promise<Buffer> {
    if (format === ReportFormat.CSV) {
      if (!rows.length) return Buffer.from('');
      const headers = Object.keys(rows[0]);
      const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const lines = [headers.map(escape).join(','), ...rows.map((row) => headers.map((h) => escape(row[h])).join(','))];
      return Buffer.from(lines.join('\n'), 'utf8');
    }
    if (format === ReportFormat.XLSX) {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet(name.slice(0, 31) || 'Report');
      if (rows.length) {
        sheet.columns = Object.keys(rows[0]).map((key) => ({ header: key, key, width: 22 }));
        for (const row of rows) sheet.addRow(row);
      }
      return Buffer.from(await workbook.xlsx.writeBuffer());
    }
    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40 });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.fontSize(16).text(name);
      doc.moveDown();
      doc.fontSize(9);
      for (const row of rows.slice(0, 5000)) {
        doc.text(Object.entries(row).map(([key, value]) => `${key}: ${value}`).join(' | '));
      }
      if (rows.length > 5000) doc.text(`... ${rows.length - 5000} more rows omitted from PDF (use XLSX/CSV).`);
      doc.end();
    });
  }

  async download(tenantId: string, id: string, user?: AuthenticatedUser): Promise<{ report: Awaited<ReturnType<ReportsService['findOne']>>; buffer: Buffer; filename: string }> {
    const report = await this.findOne(tenantId, id, user);
    if (!report.fileKey || report.status !== ReportStatus.COMPLETED) {
      throw new NotFoundException('Report file is not available yet.');
    }
    const buffer = await this.storage.read(report.fileKey);
    return { report, buffer, filename: `${report.name.replace(/[^a-z0-9_-]/gi, '_')}.${report.format.toLowerCase()}` };
  }

  async remove(tenantId: string, actorId: string, id: string, user?: AuthenticatedUser) {
    const report = await this.findOne(tenantId, id, user);
    if (report.fileKey) await this.storage.delete(report.fileKey);
    await this.prisma.report.delete({ where: { id } });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Report', entityId: id });
    return { deleted: true };
  }
}
