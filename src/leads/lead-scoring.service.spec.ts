import { Test } from '@nestjs/testing';
import { LeadSource, LeadStatus } from '@prisma/client';
import { LeadScoringService } from './lead-scoring.service';
import { PrismaService } from '@/prisma/prisma.service';
import { EventBusService } from '@/common/events/event-bus.service';

describe('LeadScoringService', () => {
  let service: LeadScoringService;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        LeadScoringService,
        { provide: PrismaService, useValue: { lead: { findFirst: jest.fn() }, leadScore: { create: jest.fn() }, $transaction: jest.fn() } },
        { provide: EventBusService, useValue: { emit: jest.fn() } },
      ],
    }).compile();
    service = module.get(LeadScoringService);
  });

  it('scores a complete referral lead highly, capped at 100', () => {
    const result = service.calculate({
      email: 'a@b.com',
      phone: '+123',
      company: 'Acme',
      jobTitle: 'CEO',
      source: LeadSource.REFERRAL,
      status: LeadStatus.NEGOTIATION,
    });
    // 10 email + 10 phone + 12 company + 15 senior title + 20 referral + 20 negotiating = 87
    expect(result.score).toBe(87);
    expect(result.reasons.length).toBeGreaterThanOrEqual(6);
  });

  it('scores a sparse lead low', () => {
    const result = service.calculate({
      email: null,
      phone: null,
      company: null,
      jobTitle: null,
      source: LeadSource.OTHER,
      status: LeadStatus.NEW,
    });
    expect(result.score).toBe(0);
    expect(result.reasons).toHaveLength(0);
  });

  it('rewards senior job titles', () => {
    const result = service.calculate({
      email: null,
      phone: null,
      company: null,
      jobTitle: 'VP of Sales',
      source: LeadSource.OTHER,
      status: LeadStatus.NEW,
    });
    expect(result.score).toBe(15);
  });
});
