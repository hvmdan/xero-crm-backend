import { Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { RedisService } from '@/redis/redis.service';
import { EventBusService, DomainEvent } from '@/common/events/event-bus.service';
import { AnalyticsQueryDto } from './dto/analytics.dto';

type Range = AnalyticsQueryDto;

interface AnalyticsRow {
  [key: string]: string | number | Date | null;
}

/** Entities whose mutations affect one or more cached analytics queries. */
const CACHE_RELEVANT_ENTITIES = new Set([
  'Deal',
  'Lead',
  'Customer',
  'Task',
  'Pipeline',
  'PipelineStage',
  'User',
  'Team',
]);

@Injectable()
export class AnalyticsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly events: EventBusService,
  ) {}

  onModuleInit(): void {
    this.events.onAny((event: DomainEvent) => {
      if (CACHE_RELEVANT_ENTITIES.has(event.entityType)) {
        void this.invalidate(event.tenantId);
      }
    });
  }

  private cacheKey(name: string, tenantId: string, query: Range): string {
    return `analytics:${name}:${tenantId}:${query.from ?? 'all'}:${query.to ?? 'all'}:${query.teamId ?? 'all'}`;
  }

  private dateClause(query: Range, column: Prisma.Sql): Prisma.Sql {
    if (!query.from && !query.to) return Prisma.empty;
    const conditions: Prisma.Sql[] = [];
    if (query.from) conditions.push(Prisma.sql`${column} >= CAST(${query.from} AS timestamp)`);
    if (query.to) conditions.push(Prisma.sql`${column} <= CAST(${query.to} AS timestamp)`);
    return Prisma.sql`AND ${Prisma.join(conditions, ' AND ')}`;
  }

  private async cached<T>(key: string, factory: () => Promise<T>): Promise<T> {
    return this.redis.remember(key, 300, factory);
  }

  async salesPerformance(tenantId: string, query: Range) {
    return this.cached(this.cacheKey('sales', tenantId, query), async () => {
      const rows = await this.prisma.$queryRaw<AnalyticsRow[]>(Prisma.sql`
        SELECT
          COALESCE(SUM(CASE WHEN status = 'WON' THEN value ELSE 0 END), 0) AS "revenue",
          COUNT(*) FILTER (WHERE status = 'WON')::int AS "wonDeals",
          COUNT(*) FILTER (WHERE status = 'LOST')::int AS "lostDeals",
          COUNT(*) FILTER (WHERE status = 'OPEN')::int AS "openDeals",
          COALESCE(AVG(value) FILTER (WHERE status = 'WON'), 0) AS "averageDealValue"
        FROM "Deal"
        WHERE "tenantId" = ${tenantId} ${this.dateClause(query, Prisma.sql`"createdAt"`)}
          ${query.teamId ? Prisma.sql`AND "teamId" = ${query.teamId}` : Prisma.empty}
      `);
      const row = rows[0] ?? {};
      const won = Number(row.wonDeals ?? 0);
      const lost = Number(row.lostDeals ?? 0);
      return {
        revenue: Number(row.revenue ?? 0),
        wonDeals: won,
        lostDeals: lost,
        openDeals: Number(row.openDeals ?? 0),
        averageDealValue: Number(row.averageDealValue ?? 0),
        winRate: won + lost > 0 ? Number((won / (won + lost)).toFixed(4)) : 0,
      };
    });
  }

  async leadConversion(tenantId: string, query: Range) {
    return this.cached(this.cacheKey('leads', tenantId, query), async () => {
      const [summary] = await this.prisma.$queryRaw<AnalyticsRow[]>(Prisma.sql`
        SELECT
          COUNT(*)::int AS "totalLeads",
          COUNT(*) FILTER (WHERE "convertedAt" IS NOT NULL)::int AS "converted",
          COUNT(*) FILTER (WHERE status = 'QUALIFIED' OR status = 'PROPOSAL' OR status = 'NEGOTIATION')::int AS "qualified",
          COUNT(*) FILTER (WHERE status = 'DISQUALIFIED')::int AS "disqualified",
          COALESCE(AVG(score), 0) AS "averageScore"
        FROM "Lead"
        WHERE "tenantId" = ${tenantId} ${this.dateClause(query, Prisma.sql`"createdAt"`)}
      `);
      const total = Number(summary?.totalLeads ?? 0);
      const converted = Number(summary?.converted ?? 0);
      const bySource = await this.prisma.$queryRaw<AnalyticsRow[]>(Prisma.sql`
        SELECT source AS "source", COUNT(*)::int AS "total",
          COUNT(*) FILTER (WHERE "convertedAt" IS NOT NULL)::int AS "converted"
        FROM "Lead"
        WHERE "tenantId" = ${tenantId} ${this.dateClause(query, Prisma.sql`"createdAt"`)}
        GROUP BY source ORDER BY "total" DESC
      `);
      return {
        totalLeads: total,
        converted,
        qualified: Number(summary?.qualified ?? 0),
        disqualified: Number(summary?.disqualified ?? 0),
        averageScore: Number(summary?.averageScore ?? 0),
        conversionRate: total ? Number((converted / total).toFixed(4)) : 0,
        bySource: bySource.map((row) => ({
          source: row.source,
          total: Number(row.total),
          converted: Number(row.converted),
          rate: Number(row.total) ? Number((Number(row.converted) / Number(row.total)).toFixed(4)) : 0,
        })),
      };
    });
  }

  async pipelineAnalytics(tenantId: string, query: Range) {
    return this.cached(this.cacheKey('pipeline', tenantId, query), async () => {
      const rows = await this.prisma.$queryRaw<AnalyticsRow[]>(Prisma.sql`
        SELECT p.name AS "pipeline", s.name AS "stage", s.position AS "position",
          COUNT(d.id)::int AS "deals", COALESCE(SUM(d.value), 0) AS "value",
          COALESCE(AVG(d.probability), 0) AS "averageProbability"
        FROM "Pipeline" p
        LEFT JOIN "PipelineStage" s ON s."pipelineId" = p.id
        LEFT JOIN "Deal" d ON d."stageId" = s.id AND d."tenantId" = ${tenantId}
          ${this.dateClause(query, Prisma.sql`d."createdAt"`)}
        WHERE p."tenantId" = ${tenantId}
        GROUP BY p.name, s.name, s.position
        ORDER BY p.name, s.position
      `);
      return rows.map((row) => ({
        pipeline: row.pipeline,
        stage: row.stage,
        position: Number(row.position),
        deals: Number(row.deals),
        value: Number(row.value),
        averageProbability: Number(row.averageProbability),
      }));
    });
  }

  async revenue(tenantId: string, query: Range) {
    return this.cached(this.cacheKey('revenue', tenantId, query), async () => {
      const rows = await this.prisma.$queryRaw<AnalyticsRow[]>(Prisma.sql`
        SELECT TO_CHAR(DATE_TRUNC('month', "actualCloseDate"), 'YYYY-MM') AS "month",
          SUM(value) AS "revenue", COUNT(*)::int AS "deals"
        FROM "Deal"
        WHERE "tenantId" = ${tenantId} AND status = 'WON' AND "actualCloseDate" IS NOT NULL
          ${this.dateClause(query, Prisma.sql`"actualCloseDate"`)}
        GROUP BY DATE_TRUNC('month', "actualCloseDate")
        ORDER BY DATE_TRUNC('month', "actualCloseDate")
      `);
      return rows.map((row) => ({
        month: row.month,
        revenue: Number(row.revenue),
        deals: Number(row.deals),
      }));
    });
  }

  async teamPerformance(tenantId: string, query: Range) {
    return this.cached(this.cacheKey('team', tenantId, query), async () => {
      const rows = await this.prisma.$queryRaw<AnalyticsRow[]>(Prisma.sql`
        SELECT COALESCE(u."firstName" || ' ' || u."lastName", 'Unassigned') AS "owner",
          COUNT(*)::int AS "deals",
          COUNT(*) FILTER (WHERE d.status = 'WON')::int AS "won",
          COALESCE(SUM(d.value) FILTER (WHERE d.status = 'WON'), 0) AS "revenue"
        FROM "Deal" d
        LEFT JOIN "User" u ON u.id = d."ownerId"
        WHERE d."tenantId" = ${tenantId} ${this.dateClause(query, Prisma.sql`d."createdAt"`)}
          ${query.teamId ? Prisma.sql`AND d."teamId" = ${query.teamId}` : Prisma.empty}
        GROUP BY u."firstName", u."lastName"
        ORDER BY "revenue" DESC
      `);
      return rows.map((row) => ({
        owner: row.owner,
        deals: Number(row.deals),
        won: Number(row.won),
        revenue: Number(row.revenue),
      }));
    });
  }

  async customerAcquisition(tenantId: string, query: Range) {
    return this.cached(this.cacheKey('customers', tenantId, query), async () => {
      const rows = await this.prisma.$queryRaw<AnalyticsRow[]>(Prisma.sql`
        SELECT TO_CHAR(DATE_TRUNC('month', "createdAt"), 'YYYY-MM') AS "month",
          COUNT(*)::int AS "customers",
          COUNT(*) FILTER (WHERE source IS NOT NULL)::int AS "sourced"
        FROM "Customer"
        WHERE "tenantId" = ${tenantId} ${this.dateClause(query, Prisma.sql`"createdAt"`)}
        GROUP BY DATE_TRUNC('month', "createdAt")
        ORDER BY DATE_TRUNC('month', "createdAt")
      `);
      return rows.map((row) => ({
        month: row.month,
        customers: Number(row.customers),
        sourced: Number(row.sourced),
      }));
    });
  }

  async dashboard(tenantId: string, query: Range) {
    const [sales, leads, revenue, acquisition] = await Promise.all([
      this.salesPerformance(tenantId, query),
      this.leadConversion(tenantId, query),
      this.revenue(tenantId, query),
      this.customerAcquisition(tenantId, query),
    ]);
    return { sales, leads, revenue, acquisition };
  }

  async invalidate(tenantId: string): Promise<void> {
    await this.redis.delPattern(`analytics:*:${tenantId}:*`);
  }
}
