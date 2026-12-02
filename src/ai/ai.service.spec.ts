import { Test } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiService, RuleBasedAiProvider } from './ai.service';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';

describe('RuleBasedAiProvider', () => {
  const provider = new RuleBasedAiProvider();

  it('scores a complete, engaged lead highly', () => {
    const result = provider.scoreLead({
      leadId: 'l1',
      tenantId: 't1',
      fields: {
        hasEmail: true,
        hasPhone: true,
        hasCompany: true,
        seniorTitle: true,
        source: 'REFERRAL',
        status: 'QUALIFIED',
        activityCount: 10,
        openTaskCount: 3,
        noteCount: 5,
      },
    });
    // 10 email + 10 phone + 12 company + 15 senior + 15 engagement + 6 notes + 6 tasks + 8 status = 82
    expect(result.score).toBe(82);
    expect(result.factors.length).toBeGreaterThan(3);
  });

  it('returns zero for a sparse lead', () => {
    const result = provider.scoreLead({
      leadId: 'l1',
      tenantId: 't1',
      fields: {
        hasEmail: false,
        hasPhone: false,
        hasCompany: false,
        seniorTitle: false,
        source: 'OTHER',
        status: 'NEW',
        activityCount: 0,
        openTaskCount: 0,
        noteCount: 0,
      },
    });
    expect(result.score).toBe(0);
    expect(result.rationale).toMatch(/No positive signals/);
  });

  it('summarizes an empty interaction list', () => {
    const result = provider.summarizeInteractions({ tenantId: 't1', customerId: 'c1', interactions: [] });
    expect(result.highlights).toEqual([]);
    expect(result.summary).toMatch(/No recorded interactions/);
  });

  it('summarizes a populated interaction list', () => {
    const result = provider.summarizeInteractions({
      tenantId: 't1',
      customerId: 'c1',
      interactions: ['2026-11-01 CALL — Intro', '2026-11-02 NOTE — Interested'],
    });
    expect(result.summary).toContain('2 interaction(s)');
    expect(result.highlights[0]).toBe('2026-11-01 CALL — Intro');
  });

  it('flags overdue tasks for a customer with HIGH priority', () => {
    const result = provider.recommendNextAction({
      tenantId: 't1',
      entityType: 'customer',
      entityId: 'c1',
      signals: { overdueTaskCount: 2, openDealCount: 1, contactCount: 1, hasEmail: true, hasPhone: true, daysSinceLastActivity: 1 },
    });
    expect(result.recommendations[0].priority).toBe('HIGH');
    expect(result.recommendations[0].action).toMatch(/overdue/i);
  });

  it('recommends a close-date update for a stale deal', () => {
    const result = provider.recommendNextAction({
      tenantId: 't1',
      entityType: 'deal',
      entityId: 'd1',
      signals: { expectedCloseDatePast: true, probability: 0, hasCustomer: true, overdueTaskCount: 0, daysSinceLastActivity: 1 },
    });
    expect(result.recommendations.map((rec) => rec.action)).toContain('Update the close date');
  });
});

describe('AiService', () => {
  let service: AiService;
  const prisma = {
    lead: { findFirst: jest.fn() },
    task: { count: jest.fn() },
    customer: { findFirst: jest.fn() },
    deal: { findFirst: jest.fn(), count: jest.fn() },
    aiRequestLog: { create: jest.fn() },
    aiProviderConfig: { findMany: jest.fn(), upsert: jest.fn() },
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        AiService,
        RuleBasedAiProvider,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: { get: jest.fn() } },
        { provide: AuditService, useValue: { record: jest.fn() } },
      ],
    }).compile();
    service = module.get(AiService);
  });

  it('throws NotFound when scoring a missing lead and logs the request', async () => {
    prisma.lead.findFirst.mockResolvedValue(null);
    prisma.aiRequestLog.create.mockResolvedValue({});
    await expect(service.scoreLead('t1', 'u1', 'missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.aiRequestLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'NOT_FOUND' }) }),
    );
  });

  it('scores an existing lead', async () => {
    prisma.lead.findFirst.mockResolvedValue({
      id: 'l1',
      tenantId: 't1',
      email: 'a@b.com',
      phone: '+1',
      company: 'Acme',
      jobTitle: 'CEO',
      source: 'REFERRAL',
      status: 'NEW',
      score: 12,
      _count: { activities: 3, notes: 1 },
    });
    prisma.task.count.mockResolvedValue(1);
    prisma.aiRequestLog.create.mockResolvedValue({});
    const result = await service.scoreLead('t1', 'u1', 'l1');
    expect(result.score).toBeGreaterThan(0);
    expect(result.previousScore).toBe(12);
  });

  it('summarizes an existing customer', async () => {
    prisma.customer.findFirst.mockResolvedValue({
      id: 'c1',
      tenantId: 't1',
      email: 'a@b.com',
      phone: null,
      status: 'ACTIVE',
      activities: [{ type: 'CALL', subject: 'Intro', occurredAt: new Date('2026-11-01') }],
      notes: [{ content: 'Interested', createdAt: new Date('2026-11-02') }],
      deals: [{ name: 'D1', status: 'OPEN', value: 1000, currency: 'USD' }],
      tasks: [{ id: 'task1' }],
    });
    prisma.aiRequestLog.create.mockResolvedValue({});
    const result = await service.summarize('t1', 'u1', 'c1');
    expect(result.counts.openDeals).toBe(1);
    expect(result.summary).toContain('interaction');
  });

  it('applies TEAM record visibility to AI lookups', async () => {
    const user = {
      id: 'u1',
      tenantId: 't1',
      roles: ['SALES_REP'],
      teamIds: ['team1'],
      visibilityMode: 'TEAM',
    } as never;
    prisma.lead.findFirst.mockResolvedValue({
      id: 'l1',
      tenantId: 't1',
      email: 'a@b.com',
      phone: '+1',
      company: 'Acme',
      jobTitle: 'CEO',
      source: 'REFERRAL',
      status: 'NEW',
      score: 12,
      _count: { activities: 3, notes: 1 },
    });
    prisma.task.count.mockResolvedValue(0);
    prisma.aiRequestLog.create.mockResolvedValue({});

    await service.scoreLead('t1', 'u1', 'l1', user);

    expect(prisma.lead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [{ ownerId: 'u1' }, { teamId: { in: ['team1'] } }, { ownerId: null, teamId: null }],
        }),
      }),
    );
  });

  it('does not report Infinity for leads without a qualification timestamp', async () => {
    prisma.lead.findFirst.mockResolvedValue({
      id: 'l2',
      tenantId: 't1',
      email: 'a@b.com',
      phone: '+1',
      status: 'NEW',
      score: 0,
      convertedAt: null,
      qualifiedAt: null,
      updatedAt: new Date(),
    });
    prisma.task.count.mockResolvedValue(0);
    prisma.aiRequestLog.create.mockResolvedValue({});

    const result = await service.recommend('t1', 'u1', 'lead', 'l2');
    expect(JSON.stringify(result)).not.toContain('Infinity');
  });

  it('rejects an unsupported recommendation entity type', async () => {
    await expect(service.recommend('t1', 'u1', 'invoice', 'x')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('recommends for an existing deal', async () => {
    prisma.deal.findFirst.mockResolvedValue({
      id: 'd1',
      tenantId: 't1',
      status: 'OPEN',
      probability: 0,
      customerId: 'c1',
      expectedCloseDate: new Date('2000-01-01'),
      activities: [],
    });
    prisma.task.count.mockResolvedValue(0);
    prisma.aiRequestLog.create.mockResolvedValue({});
    const result = await service.recommend('t1', 'u1', 'deal', 'd1');
    expect(result.entityType).toBe('deal');
    expect(result.recommendations.map((rec) => rec.action)).toContain('Update the close date');
  });
});
