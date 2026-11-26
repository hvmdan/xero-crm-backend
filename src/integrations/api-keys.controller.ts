import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@/common/decorators/access.decorator';
import { CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { IntegrationsService } from './integrations.service';
import { ApiKeyQueryDto, CreateApiKeyDto } from './dto/integrations.dto';

@ApiTags('API Keys')
@Controller('api-keys')
export class ApiKeysController {
  constructor(private readonly integrationsService: IntegrationsService) {}

  @Get()
  @Permissions('api-keys:read')
  findAll(@TenantId() tenantId: string, @Query() query: ApiKeyQueryDto) {
    return this.integrationsService.apiKeys(tenantId, query);
  }

  @Get(':id')
  @Permissions('api-keys:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.integrationsService.findApiKey(tenantId, id);
  }

  @Post()
  @Permissions('api-keys:write')
  @ApiOperation({ summary: 'Create a scoped API key (plaintext returned once)' })
  create(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Body() dto: CreateApiKeyDto) {
    return this.integrationsService.createApiKey(tenantId, actorId, dto);
  }

  @Post(':id/revoke')
  @Permissions('api-keys:write')
  revoke(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string) {
    return this.integrationsService.revokeApiKey(tenantId, actorId, id);
  }
}
