import { Test } from '@nestjs/testing';
import { ReportFormat, ReportStatus, ReportType } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { QueueService } from '@/queue/queue.service';
import { AuditService } from '@/audit-logs/audit.service';
import { STORAGE_PROVIDER } from '@/files/storage.provider';
import { ReportsService } from './reports.service';

describe('ReportsService CUSTOM reports and filters', () => {
  let service: ReportsService;
  const prisma = {
    report: {
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
      update: jest.fn().mockResolvedValue({ id: 'r1' }),
      delete: jest.fn(),
    },
    deal: { findMany: jest.fn().mockResolvedValue([]) },
    lead: { findMany: jest.fn().mockResolvedValue([]) },
    customer: { findMany: jest.fn().mockResolvedValue([]) },
    task: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const queue = { add: jest.fn() };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const storage = { save: jest.fn().mockResolvedValue({ storageKey: 'k', size: 0, checksum: 'c' }), read: jest.fn(), delete: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        ReportsService,
        { provide: PrismaService, useValue: prisma },
        { provide: QueueService, useValue: queue },
        { provide: AuditService, useValue: audit },
        { provide: STORAGE_PROVIDER, useValue: storage },
      ],
    }).compile();
    service = module.get(ReportsService);
  });

  it('fails a CUSTOM report that has no entity filter', async () => {
    prisma.report.findFirst.mockResolvedValue({
      id: 'r1',
      tenantId: 't1',
      name: 'Custom',
      type: ReportType.CUSTOM,
      format: ReportFormat.CSV,
      filters: {},
      status: ReportStatus.PENDING,
    });
    await expect(
      service.processReport({ data: { tenantId: 't1', reportId: 'r1' } } as never),
    ).rejects.toThrow(/filters.entity is required/);
    expect(prisma.report.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: ReportStatus.FAILED }) }),
    );
  });

  it('applies status and team filters to a CUSTOM deal report', async () => {
    prisma.report.findFirst.mockResolvedValue({
      id: 'r1',
      tenantId: 't1',
      name: 'Custom deals',
      type: ReportType.CUSTOM,
      format: ReportFormat.CSV,
      filters: { entity: 'deal', status: 'WON', teamId: 'team1' },
      status: ReportStatus.PENDING,
    });
    await service.processReport({ data: { tenantId: 't1', reportId: 'r1' } } as never);
    expect(prisma.deal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 't1', status: 'WON', teamId: 'team1' }),
      }),
    );
  });
});
