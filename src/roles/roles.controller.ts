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
import { RolesService } from './roles.service';
import {
  AssignPermissionsDto,
  CreateRoleDto,
  RoleQueryDto,
  UpdateRoleDto,
} from './dto/roles.dto';

@ApiTags('Roles')
@Controller('roles')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Get()
  @Permissions('roles:read')
  findAll(@TenantId() tenantId: string, @Query() query: RoleQueryDto) {
    return this.rolesService.findAll(tenantId, query);
  }

  @Get(':id')
  @Permissions('roles:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.rolesService.findOne(tenantId, id);
  }

  @Get(':id/members')
  @Permissions('users:read')
  members(@TenantId() tenantId: string, @Param('id') id: string, @Query() query: RoleQueryDto) {
    return this.rolesService.members(tenantId, id, query);
  }

  @Post()
  @Permissions('roles:write')
  create(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('roles') actorRoles: string[],
    @CurrentUser('permissions') actorPermissions: string[],
    @Body() dto: CreateRoleDto,
  ) {
    return this.rolesService.create(tenantId, actorId, actorRoles ?? [], actorPermissions ?? [], dto);
  }

  @Patch(':id')
  @Permissions('roles:write')
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('roles') actorRoles: string[],
    @CurrentUser('permissions') actorPermissions: string[],
    @Param('id') id: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.rolesService.update(tenantId, actorId, actorRoles ?? [], actorPermissions ?? [], id, dto);
  }

  @Patch(':id/permissions')
  @Permissions('roles:write')
  assignPermissions(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('roles') actorRoles: string[],
    @CurrentUser('permissions') actorPermissions: string[],
    @Param('id') id: string,
    @Body() dto: AssignPermissionsDto,
  ) {
    return this.rolesService.assignPermissions(tenantId, actorId, actorRoles ?? [], actorPermissions ?? [], id, dto);
  }

  @Delete(':id')
  @Permissions('roles:write')
  remove(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('roles') actorRoles: string[],
    @Param('id') id: string,
  ) {
    return this.rolesService.remove(tenantId, actorId, actorRoles ?? [], id);
  }
}
