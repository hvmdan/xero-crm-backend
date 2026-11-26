import { Injectable } from '@nestjs/common';
import { Lead, LeadSource, LeadStatus, Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { EventBusService } from '@/common/events/event-bus.service';

export interface ScoreResult {
  score: number;
  reasons: string[];
}

const SOURCE_WEIGHTS: Record<LeadSource, number> = {
  REFERRAL: 20,
  PARTNER: 15,
  EVENT: 12,
  WEBSITE: 8,
  ORGANIC_SEARCH: 7,
  PAID_ADS: 5,
  SOCIAL_MEDIA: 5,
  EMAIL: 6,
  PHONE: 8,
  OTHER: 0,
};

const STATUS_WEIGHTS: Partial<Record<LeadStatus, number>> = {
  CONTACTED: 5,
  QUALIFIED: 10,
  PROPOSAL: 15,
  NEGOTIATION: 20,
  WON: 25,
};

/**
 * Deterministic rules-based scoring engine. This is NOT AI.
 * The AI module only provides provider interfaces for a future implementation.
 */
@Injectable()
export class LeadScoringService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventBusService,
  ) {}

  calculate(lead: Pick<Lead, 'email' | 'phone' | 'company' | 'jobTitle' | 'source' | 'status'>): ScoreResult {
    let score = 0;
    const reasons: string[] = [];
    const add = (points: number, reason: string) => {
      score += points;
      reasons.push(`${reason} (+${points})`);
    };

    if (lead.email) add(10, 'Email provided');
    if (lead.phone) add(10, 'Phone provided');
    if (lead.company) add(12, 'Company provided');
    if (lead.jobTitle && /ceo|cto|founder|owner|director|manager|head|vp/i.test(lead.jobTitle)) {
      add(15, 'Senior job title');
    }
    const sourceWeight = SOURCE_WEIGHTS[lead.source] ?? 0;
    if (sourceWeight) add(sourceWeight, `Source: ${lead.source}`);
    const statusWeight = STATUS_WEIGHTS[lead.status] ?? 0;
    if (statusWeight) add(statusWeight, `Status: ${lead.status}`);

    score = Math.min(100, Math.max(0, score));
    return { score, reasons };
  }

  /** Persists a score snapshot and applies automatic qualification at >= 70. */
  async recalculate(tenantId: string, leadId: string, actorId?: string): Promise<ScoreResult> {
    const lead = await this.prisma.lead.findFirst({ where: { id: leadId, tenantId } });
    if (!lead) throw new Error('Lead not found during scoring.');
    const result = this.calculate(lead);

    const shouldAutoQualify =
      lead.status === LeadStatus.NEW && result.score >= 70 && !lead.convertedAt;

    await this.prisma.$transaction([
      this.prisma.leadScore.create({
        data: {
          tenantId,
          leadId,
          score: result.score,
          reasons: result.reasons as Prisma.InputJsonValue,
          modelVersion: 'rules-v1',
          createdById: actorId,
        },
      }),
      this.prisma.lead.update({
        where: { id: leadId },
        data: {
          score: result.score,
          ...(shouldAutoQualify ? { status: LeadStatus.QUALIFIED, qualifiedAt: new Date() } : {}),
        },
      }),
    ]);

    if (shouldAutoQualify) {
      this.events.emit({
        type: 'lead.qualified',
        tenantId,
        entityType: 'Lead',
        entityId: leadId,
        actorId,
        payload: { score: result.score, automatic: true },
      });
    }
    return result;
  }

  history(tenantId: string, leadId: string) {
    return this.prisma.leadScore.findMany({
      where: { tenantId, leadId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }
}
