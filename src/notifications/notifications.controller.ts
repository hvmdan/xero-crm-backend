import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@/common/decorators/access.decorator';
import { CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { NotificationsService } from './notifications.service';
import { CreateNotificationDto, NotificationQueryDto, UpdatePreferencesDto } from './dto/notifications.dto';
import { Request } from 'express';

@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'List notifications for the current user' })
  findAll(@TenantId() tenantId: string, @CurrentUser('id') userId: string, @Query() query: NotificationQueryDto) {
    return this.notificationsService.findAll(tenantId, userId, query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Get the cached unread notification count' })
  unreadCount(@TenantId() tenantId: string, @CurrentUser('id') userId: string) {
    return this.notificationsService.unreadCount(tenantId, userId);
  }

  @Get('preferences')
  preferences(@TenantId() tenantId: string, @CurrentUser('id') userId: string) {
    return this.notificationsService.preferences(tenantId, userId);
  }

  @Patch('preferences')
  setPreferences(
    @TenantId() tenantId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: UpdatePreferencesDto,
  ) {
    return this.notificationsService.setPreferences(tenantId, userId, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one notification' })
  findOne(@TenantId() tenantId: string, @CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.notificationsService.findOne(tenantId, userId, id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a notification' })
  remove(@TenantId() tenantId: string, @CurrentUser('id') userId: string, @Param('id') id: string) {
    return this.notificationsService.remove(tenantId, userId, id);
  }

  @Patch('read-all')
  markAllRead(@TenantId() tenantId: string, @CurrentUser('id') userId: string) {
    return this.notificationsService.markAllRead(tenantId, userId);
  }

  @Patch(':id/read')
  markRead(
    @TenantId() tenantId: string,
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
  ) {
    return this.notificationsService.markRead(tenantId, userId, id);
  }

  @Post()
  @Permissions('notifications:write')
  @ApiOperation({ summary: 'Create a notification (in-app via WebSocket, email via queue)' })
  create(@TenantId() tenantId: string, @Body() dto: CreateNotificationDto) {
    return this.notificationsService.create(tenantId, dto);
  }
}
