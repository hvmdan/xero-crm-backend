import { ConfigService } from '@nestjs/config';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DealStatus, Prisma, TaskStatus } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { encrypt } from '@/common/utils/crypto.util';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { recordVisibilityWhere, visibleParentWhere } from '@/common/visibility/visibility.util';
import {
  AiProvider,
  LeadScoringInput,
  Recommendation,
  RecommendationInput,
  RecommendationResult,
  SummarizationInput,
  SummarizationResult,
} from './ai-provider.interface';

const SENIOR_TITLE = /ceo|cto|founder|owner|director|manager|head|vp|chief/i;
const SUPPORTED_ENTITY_TYPES = ['customer', 'lead', 'deal'] as const;
type EntityType = (typeof SUPPORTED_ENTITY_TYPES)[number];

/**
 * Deterministic, offline provider for the three AI capabilities. It applies
 * transparent heuristics and makes no network calls, so it runs without any
 * external credentials. A hosted provider can replace it without changing
 * {@link AiService}.
 */
@Injectable()
export class RuleBasedAiProvider implements AiProvider {
  readonly name = 'rule-based-deterministic';

  scoreLead(input: LeadScoringInput): { score: number; rationale: string; factors: { label: string; points: number }[] } {
    const { fields } = input;
    const factors: { label: string; points: number }[] = [];
    const add = (label: string, points: number) => {
      if (points > 0) factors.push({ label, points });
    };

    if (fields.hasEmail) add('Email provided', 10);
    if (fields.hasPhone) add('Phone provided', 10);
    if (fields.hasCompany) add('Company provided', 12);
    if (fields.seniorTitle) add('Senior decision-maker title', 15);
    if (fields.activityCount > 0) add(`Engagement: ${fields.activityCount} activity record(s)`, Math.min(15, fields.activityCount * 3));
    if (fields.noteCount > 0) add(`Notes captured: ${fields.noteCount}`, Math.min(6, fields.noteCount * 2));
    if (fields.openTaskCount > 0) add(`Open follow-up(s): ${fields.openTaskCount}`, Math.min(6, fields.openTaskCount * 2));
    if (fields.status === 'QUALIFIED' || fields.status === 'NEGOTIATION' || fields.status === 'PROPOSAL') {
      add(`Advanced status: ${fields.status}`, 8);
    }

    const score = Math.max(0, Math.min(100, factors.reduce((total, factor) => total + factor.points, 0)));
    const rationale = factors.length
      ? factors.map((factor) => `${factor.label} (+${factor.points})`).join('; ')
      : 'No positive signals found.';
    return { score, rationale, factors };
  }

  summarizeInteractions(input: SummarizationInput): SummarizationResult {
    const { interactions } = input;
    if (interactions.length === 0) {
      return { summary: 'No recorded interactions for this customer yet.', highlights: [] };
    }
    const highlights = interactions.slice(0, 5);
    const summary = `${interactions.length} interaction(s) on record. Most recent: ${highlights[0]}.`;
    return { summary, highlights };
  }

  recommendNextAction(input: RecommendationInput): RecommendationResult {
    const signals = input.signals;
    const recommendations: Recommendation[] = [];
    const push = (action: string, reason: string, priority: Recommendation['priority']) =>
      recommendations.push({ action, reason, priority });
    const num = (key: string): number => Number(signals[key] ?? 0);
    const bool = (key: string): boolean => signals[key] === true;

    switch (input.entityType as EntityType) {
      case 'customer': {
        if (num('overdueTaskCount') > 0) push('Clear overdue tasks', `${num('overdueTaskCount')} task(s) are past due.`, 'HIGH');
        if (num('openDealCount') === 0) push('Create an opportunity', 'Customer has no open deals in the pipeline.', 'MEDIUM');
        if (num('contactCount') === 0) push('Add a contact', 'No contact is associated with this customer.', 'MEDIUM');
        if (!bool('hasEmail') && !bool('hasPhone')) push('Enrich contact details', 'No email or phone number on file.', 'MEDIUM');
        if (num('daysSinceLastActivity') >= 30) push('Schedule a check-in', `No activity logged for ${num('daysSinceLastActivity')} day(s).`, 'MEDIUM');
        break;
      }
      case 'lead': {
        if (bool('converted')) push('No action required', 'Lead has already been converted.', 'LOW');
        if (num('overdueTaskCount') > 0) push('Clear overdue tasks', `${num('overdueTaskCount')} task(s) are past due.`, 'HIGH');
        if (!bool('converted') && num('score') >= 70 && signals['status'] === 'NEW') push('Qualify this lead', `Predicted fit score is ${num('score')}.`, 'HIGH');
        if (!bool('hasEmail') && !bool('hasPhone')) push('Enrich contact details', 'No email or phone number on file.', 'MEDIUM');
        if (num('daysSinceLastActivity') >= 14) push('Follow up', `No activity logged for ${num('daysSinceLastActivity')} day(s).`, 'MEDIUM');
        break;
      }
      case 'deal': {
        if (num('overdueTaskCount') > 0) push('Clear overdue tasks', `${num('overdueTaskCount')} task(s) are past due.`, 'HIGH');
        if (bool('expectedCloseDatePast')) push('Update the close date', 'Expected close date is in the past while the deal is still open.', 'HIGH');
        if (num('probability') === 0) push('Set the win probability', 'Deal probability is 0%, so forecasting is unreliable.', 'MEDIUM');
        if (!bool('hasCustomer')) push('Link a customer', 'Deal is not linked to any customer.', 'MEDIUM');
        if (num('daysSinceLastActivity') >= 14) push('Nudge the deal', `No activity logged for ${num('daysSinceLastActivity')} day(s).`, 'MEDIUM');
        break;
      }
    }

    if (recommendations.length === 0) {
      recommendations.push({ action: 'No action required', reason: 'No risk signals detected for this record.', priority: 'LOW' });
    }
    return { recommendations };
  }
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly provider: RuleBasedAiProvider,
  ) {}

  status() {
    return {
      aiEnabled: this.config.get<boolean>('ai.enabled'),
      configuredProvider: this.config.get<string>('ai.provider'),
      activeProvider: this.provider.name,
      capabilities: ['lead_scoring', 'summarization', 'recommendations'],
      implemented: true,
      note: 'Deterministic, offline heuristics. No external AI provider is called.',
    };
  }

  private async log(
    tenantId: string,
    actorId: string | undefined,
    capability: string,
    startedAt: number,
    status = 'SUCCESS',
    error?: string,
  ) {
    await this.prisma.aiRequestLog.create({
      data: {
        tenantId,
        actorId,
        capability,
        status,
        provider: this.provider.name,
        latencyMs: Date.now() - startedAt,
        error,
      },
    });
  }

  private daysSince(date: Date | null | undefined): number {
    if (!date) return 0;
    return Math.max(0, Math.floor((Date.now() - date.getTime()) / 86_400_000));
  }

  async scoreLead(tenantId: string, actorId: string, leadId: string, user?: AuthenticatedUser) {
    const startedAt = Date.now();
    const lead = await this.prisma.lead.findFirst({
      where: {
        id: leadId,
        tenantId,
        ...(recordVisibilityWhere(user, 'Lead') as Prisma.LeadWhereInput),
      },
      include: { _count: { select: { activities: true, notes: true } } },
    });
    if (!lead) {
      await this.log(tenantId, actorId, 'lead_scoring', startedAt, 'NOT_FOUND', 'Lead not found');
      throw new NotFoundException('Lead not found.');
    }
    const openTaskCount = await this.prisma.task.count({
      where: { tenantId, leadId, status: { in: [TaskStatus.PENDING, TaskStatus.IN_PROGRESS] } },
    });

    const result = this.provider.scoreLead({
      leadId,
      tenantId,
      fields: {
        hasEmail: Boolean(lead.email),
        hasPhone: Boolean(lead.phone),
        hasCompany: Boolean(lead.company),
        seniorTitle: SENIOR_TITLE.test(lead.jobTitle ?? ''),
        source: lead.source,
        status: lead.status,
        activityCount: lead._count.activities,
        openTaskCount,
        noteCount: lead._count.notes,
      },
    });

    await this.log(tenantId, actorId, 'lead_scoring', startedAt);
    return {
      leadId,
      score: result.score,
      rationale: result.rationale,
      factors: result.factors,
      previousScore: lead.score,
    };
  }

  async summarize(tenantId: string, actorId: string, customerId: string, user?: AuthenticatedUser) {
    const startedAt = Date.now();
    const customer = await this.prisma.customer.findFirst({
      where: {
        id: customerId,
        tenantId,
        ...(recordVisibilityWhere(user, 'Customer') as Prisma.CustomerWhereInput),
      },
      include: {
        activities: { orderBy: { occurredAt: 'desc' }, take: 20 },
        notes: { orderBy: { createdAt: 'desc' }, take: 10 },
        deals: { select: { name: true, status: true, value: true, currency: true } },
        tasks: { where: { status: { in: [TaskStatus.PENDING, TaskStatus.IN_PROGRESS] } }, select: { id: true } },
      },
    });
    if (!customer) {
      await this.log(tenantId, actorId, 'summarization', startedAt, 'NOT_FOUND', 'Customer not found');
      throw new NotFoundException('Customer not found.');
    }

    const entries: { at: Date; text: string }[] = [
      ...customer.activities.map((activity) => ({
        at: activity.occurredAt,
        text: `${activity.type}${activity.subject ? ` — ${activity.subject}` : ''}`,
      })),
      ...customer.notes.map((note) => ({
        at: note.createdAt,
        text: `NOTE — ${note.content.slice(0, 140)}`,
      })),
    ];
    const interactions = entries
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .map((entry) => `${entry.at.toISOString().slice(0, 10)} ${entry.text}`);

    const result: SummarizationResult = this.provider.summarizeInteractions({ tenantId, customerId, interactions });

    await this.log(tenantId, actorId, 'summarization', startedAt);
    return {
      customerId,
      summary: result.summary,
      highlights: result.highlights,
      counts: {
        activities: customer.activities.length,
        notes: customer.notes.length,
        deals: customer.deals.length,
        openDeals: customer.deals.filter((deal) => deal.status === DealStatus.OPEN).length,
        openTasks: customer.tasks.length,
      },
    };
  }

  async recommend(tenantId: string, actorId: string, entityType: string, entityId: string, user?: AuthenticatedUser) {
    const startedAt = Date.now();
    const type = entityType.toLowerCase() as EntityType;
    if (!SUPPORTED_ENTITY_TYPES.includes(type)) {
      throw new BadRequestException(`Unsupported entity type. Use one of: ${SUPPORTED_ENTITY_TYPES.join(', ')}.`);
    }

    const signals = await this.buildSignals(tenantId, type, entityId, user);
    if (!signals) {
      await this.log(tenantId, actorId, 'recommendation', startedAt, 'NOT_FOUND', `${entityType} not found`);
      throw new NotFoundException(`${entityType} not found.`);
    }

    const result: RecommendationResult = this.provider.recommendNextAction({ tenantId, entityType: type, entityId, signals });
    await this.log(tenantId, actorId, 'recommendation', startedAt);
    return { entityType: type, entityId, recommendations: result.recommendations };
  }

  private async buildSignals(
    tenantId: string,
    type: EntityType,
    entityId: string,
    user?: AuthenticatedUser,
  ): Promise<Record<string, unknown> | null> {
    if (type === 'customer') {
      const customer = await this.prisma.customer.findFirst({
        where: {
          id: entityId,
          tenantId,
          ...(visibleParentWhere(user, 'customer') as Prisma.CustomerWhereInput),
        },
        include: {
          _count: { select: { contacts: true, deals: true } },
          activities: { orderBy: { occurredAt: 'desc' }, take: 1 },
        },
      });
      if (!customer) return null;
      const overdueTaskCount = await this.prisma.task.count({
        where: { tenantId, customerId: entityId, status: { in: [TaskStatus.PENDING, TaskStatus.IN_PROGRESS] }, dueAt: { lt: new Date() } },
      });
      const openDealCount = await this.prisma.deal.count({ where: { tenantId, customerId: entityId, status: DealStatus.OPEN } });
      return {
        hasEmail: Boolean(customer.email),
        hasPhone: Boolean(customer.phone),
        status: customer.status,
        contactCount: customer._count.contacts,
        dealCount: customer._count.deals,
        openDealCount,
        overdueTaskCount,
        daysSinceLastActivity: this.daysSince(customer.activities[0]?.occurredAt),
      };
    }

    if (type === 'lead') {
      const lead = await this.prisma.lead.findFirst({
        where: { id: entityId, tenantId, ...(visibleParentWhere(user, 'lead') as Prisma.LeadWhereInput) },
      });
      if (!lead) return null;
      const overdueTaskCount = await this.prisma.task.count({
        where: { tenantId, leadId: entityId, status: { in: [TaskStatus.PENDING, TaskStatus.IN_PROGRESS] }, dueAt: { lt: new Date() } },
      });
      return {
        hasEmail: Boolean(lead.email),
        hasPhone: Boolean(lead.phone),
        status: lead.status,
        score: lead.score,
        converted: Boolean(lead.convertedAt),
        overdueTaskCount,
        daysSinceLastActivity: this.daysSince(lead.updatedAt),
      };
    }

    const deal = await this.prisma.deal.findFirst({
      where: {
        id: entityId,
        tenantId,
        ...(visibleParentWhere(user, 'deal') as Prisma.DealWhereInput),
      },
      include: { activities: { orderBy: { occurredAt: 'desc' }, take: 1 } },
    });
    if (!deal) return null;
    const overdueTaskCount = await this.prisma.task.count({
      where: { tenantId, dealId: entityId, status: { in: [TaskStatus.PENDING, TaskStatus.IN_PROGRESS] }, dueAt: { lt: new Date() } },
    });
    return {
      status: deal.status,
      probability: deal.probability,
      hasCustomer: Boolean(deal.customerId),
      expectedCloseDatePast: Boolean(deal.expectedCloseDate && deal.expectedCloseDate.getTime() < Date.now()),
      overdueTaskCount,
      daysSinceLastActivity: this.daysSince(deal.activities[0]?.occurredAt),
    };
  }

  configs(tenantId: string) {
    return this.prisma.aiProviderConfig.findMany({
      where: { tenantId },
      select: { id: true, provider: true, model: true, isEnabled: true, createdAt: true, updatedAt: true },
    });
  }

  async configure(
    tenantId: string,
    actorId: string,
    payload: {
      provider: string;
      model?: string;
      apiKey?: string;
      isEnabled?: boolean;
      config?: Record<string, unknown>;
    },
  ) {
    const key = this.config.get<string>('auth.encryptionKey') ?? '';
    const config = await this.prisma.aiProviderConfig.upsert({
      where: { tenantId_provider: { tenantId, provider: payload.provider } },
      update: {
        model: payload.model,
        apiKey: payload.apiKey ? encrypt(payload.apiKey, key) : undefined,
        isEnabled: payload.isEnabled ?? false,
        config: payload.config ? (payload.config as Prisma.InputJsonValue) : undefined,
      },
      create: {
        tenantId,
        provider: payload.provider,
        model: payload.model,
        apiKey: payload.apiKey ? encrypt(payload.apiKey, key) : null,
        isEnabled: payload.isEnabled ?? false,
        config: (payload.config ?? {}) as Prisma.InputJsonValue,
      },
      select: { id: true, provider: true, model: true, isEnabled: true, createdAt: true },
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'AiProviderConfig', entityId: config.id });
    return config;
  }
}
