import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@/common/decorators/access.decorator';
import { CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { IntegrationsService } from './integrations.service';
import {
  CreateIntegrationDto,
  IntegrationQueryDto,
  UpdateIntegrationDto,
} from './dto/integrations.dto';

@ApiTags('Integrations & API Keys')
@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly integrationsService: IntegrationsService) {}

  @Get()
  @Permissions('integrations:read')
  findAll(@TenantId() tenantId: string, @Query() query: IntegrationQueryDto) {
    return this.integrationsService.integrations(tenantId, query);
  }

  @Get(':id')
  @Permissions('integrations:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.integrationsService.integration(tenantId, id);
  }

  @Post()
  @Permissions('integrations:write')
  @ApiOperation({ summary: 'Configure an integration; credentials are encrypted at rest' })
  upsert(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Body() dto: CreateIntegrationDto,
  ) {
    return this.integrationsService.upsertIntegration(tenantId, actorId, dto);
  }

  @Patch(':id')
  @Permissions('integrations:write')
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateIntegrationDto,
  ) {
    return this.integrationsService.updateIntegration(tenantId, actorId, id, dto);
  }

  @Delete(':id')
  @Permissions('integrations:write')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string) {
    return this.integrationsService.removeIntegration(tenantId, actorId, id);
  }
}
