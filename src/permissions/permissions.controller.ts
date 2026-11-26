import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { Permissions } from '@/common/decorators/access.decorator';
import { CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { PaginationQueryDto } from '@/common/dto/pagination.dto';
import { PermissionsService } from './permissions.service';

class CreatePermissionDto {
  @IsString() name: string;
  @IsString() resource: string;
  @IsString() action: string;
  @IsOptional() @IsString() description?: string;
}

class PermissionQueryDto extends PaginationQueryDto {
  @IsOptional() @IsString() resource?: string;
  @IsOptional() @IsIn(['asc', 'desc']) order?: 'asc' | 'desc';
}

@ApiTags('Permissions')
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly permissionsService: PermissionsService) {}

  @Get()
  @Permissions('roles:read')
  @ApiOperation({ summary: 'List all permissions (global catalogue)' })
  findAll(@Query() query: PermissionQueryDto) {
    return this.permissionsService.findAll(query);
  }

  @Get(':id')
  @Permissions('roles:read')
  findOne(@Param('id') id: string) {
    return this.permissionsService.findOne(id);
  }

  @Post()
  @Permissions('roles:write')
  @ApiOperation({ summary: 'Restore a missing canonical catalogue permission (no wildcards allowed)' })
  create(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Body() dto: CreatePermissionDto,
  ) {
    return this.permissionsService.create(dto, { tenantId, actorId });
  }

  @Delete(':id')
  @Permissions('roles:write')
  @ApiOperation({ summary: 'Delete a non-canonical permission (canonical entries are immutable)' })
  remove(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
  ) {
    return this.permissionsService.remove(id, { tenantId, actorId });
  }
}
