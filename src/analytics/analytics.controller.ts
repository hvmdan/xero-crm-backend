import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@/common/decorators/access.decorator';
import { TenantId } from '@/common/decorators/current-user.decorator';
import { AnalyticsService } from './analytics.service';
import { AnalyticsQueryDto } from './dto/analytics.dto';

@ApiTags('Analytics')
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('dashboard')
  @Permissions('analytics:read')
  @ApiOperation({ summary: 'Cached sales dashboard overview' })
  dashboard(@TenantId() tenantId: string, @Query() query: AnalyticsQueryDto) {
    return this.analyticsService.dashboard(tenantId, query);
  }

  @Get('sales')
  @Permissions('analytics:read')
  sales(@TenantId() tenantId: string, @Query() query: AnalyticsQueryDto) {
    return this.analyticsService.salesPerformance(tenantId, query);
  }

  @Get('leads')
  @Permissions('analytics:read')
  leads(@TenantId() tenantId: string, @Query() query: AnalyticsQueryDto) {
    return this.analyticsService.leadConversion(tenantId, query);
  }

  @Get('pipelines')
  @Permissions('analytics:read')
  pipelines(@TenantId() tenantId: string, @Query() query: AnalyticsQueryDto) {
    return this.analyticsService.pipelineAnalytics(tenantId, query);
  }

  @Get('revenue')
  @Permissions('analytics:read')
  revenue(@TenantId() tenantId: string, @Query() query: AnalyticsQueryDto) {
    return this.analyticsService.revenue(tenantId, query);
  }

  @Get('teams')
  @Permissions('analytics:read')
  teams(@TenantId() tenantId: string, @Query() query: AnalyticsQueryDto) {
    return this.analyticsService.teamPerformance(tenantId, query);
  }

  @Get('customers')
  @Permissions('analytics:read')
  customers(@TenantId() tenantId: string, @Query() query: AnalyticsQueryDto) {
    return this.analyticsService.customerAcquisition(tenantId, query);
  }
}
