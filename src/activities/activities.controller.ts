import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@/common/decorators/access.decorator';
import { AuthenticatedUser, CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { ActivitiesService } from './activities.service';
import { ActivityQueryDto, CreateActivityDto } from './dto/activities.dto';

@ApiTags('Activities')
@Controller('activities')
export class ActivitiesController {
  constructor(private readonly activitiesService: ActivitiesService) {}

  @Get()
  @Permissions('activities:read')
  findAll(@TenantId() tenantId: string, @Query() query: ActivityQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.activitiesService.findAll(tenantId, query, user);
  }

  @Get('timeline/:entityType/:entityId')
  @Permissions('activities:read')
  @ApiOperation({ summary: 'Timeline for a customer, contact, lead or deal' })
  timeline(
    @TenantId() tenantId: string,
    @Param('entityType') entityType: 'customer' | 'contact' | 'lead' | 'deal',
    @Param('entityId') entityId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.activitiesService.timeline(tenantId, entityType, entityId, 100, user);
  }

  @Get(':id')
  @Permissions('activities:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.activitiesService.findOne(tenantId, id, user);
  }

  @Patch(':id')
  @Permissions('activities:write')
  @ApiOperation({ summary: 'Update an activity' })
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: Partial<CreateActivityDto>,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.activitiesService.update(tenantId, actorId, id, dto, user);
  }

  @Post()
  @Permissions('activities:write')
  @ApiOperation({ summary: 'Record a call, meeting, email, WhatsApp interaction or other activity' })
  create(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Body() dto: CreateActivityDto, @CurrentUser() user: AuthenticatedUser) {
    return this.activitiesService.create(tenantId, actorId, dto, user);
  }

  @Delete(':id')
  @Permissions('activities:delete')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.activitiesService.remove(tenantId, actorId, id, user);
  }
}
