import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsObject, IsOptional, IsString } from 'class-validator';
import { Permissions } from '@/common/decorators/access.decorator';
import { AuthenticatedUser, CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { AiService } from './ai.service';

class ConfigureAiDto {
  @IsString() provider: string;
  @IsOptional() @IsString() model?: string;
  @IsOptional() @IsString() apiKey?: string;
  @IsOptional() @IsBoolean() isEnabled?: boolean;
  @IsOptional() @IsObject() config?: Record<string, unknown>;
}

@ApiTags('AI Insights')
@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Get('status')
  @Permissions('ai:read')
  @ApiOperation({ summary: 'Report deterministic rule-based AI capabilities and status' })
  status() {
    return this.aiService.status();
  }

  @Get('config')
  @Permissions('ai:read')
  config(@TenantId() tenantId: string) {
    return this.aiService.configs(tenantId);
  }

  @Put('config')
  @Permissions('ai:write')
  configure(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Body() dto: ConfigureAiDto,
  ) {
    return this.aiService.configure(tenantId, actorId, dto);
  }

  @Post('score-lead/:leadId')
  @Permissions('ai:write')
  @ApiOperation({ summary: 'Score a lead with deterministic heuristics (no external provider)' })
  scoreLead(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('leadId') leadId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.aiService.scoreLead(tenantId, actorId, leadId, user);
  }

  @Post('summarize/:customerId')
  @Permissions('ai:write')
  @ApiOperation({ summary: 'Summarize a customer timeline with deterministic heuristics' })
  summarize(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('customerId') customerId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.aiService.summarize(tenantId, actorId, customerId, user);
  }

  @Post('recommend/:entityType/:entityId')
  @Permissions('ai:write')
  @ApiOperation({ summary: 'Recommend next actions for a customer, lead or deal' })
  recommend(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('entityType') entityType: string,
    @Param('entityId') entityId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.aiService.recommend(tenantId, actorId, entityType, entityId, user);
  }
}
