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
import { AllowUnverified } from '@/common/decorators/allow-unverified.decorator';
import { UsersService } from './users.service';
import {
  AssignRolesDto,
  AssignTeamsDto,
  CreateUserDto,
  SetStatusDto,
  UpdateProfileDto,
  UpdateUserDto,
  UserQueryDto,
} from './dto/users.dto';

@ApiTags('Users')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @Permissions('users:read')
  @ApiOperation({ summary: 'List users with search, filtering, sorting and pagination' })
  findAll(@TenantId() tenantId: string, @Query() query: UserQueryDto) {
    return this.usersService.findAll(tenantId, query);
  }

  @Get('me')
  @AllowUnverified()
  @ApiOperation({ summary: 'Get the current user profile' })
  me(@TenantId() tenantId: string, @CurrentUser('id') userId: string) {
    return this.usersService.findOne(tenantId, userId);
  }

  @Patch('me')
  @AllowUnverified()
  @ApiOperation({ summary: 'Update the current user profile' })
  updateMe(
    @TenantId() tenantId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.usersService.updateProfile(tenantId, userId, dto);
  }

  @Get(':id')
  @Permissions('users:read')
  @ApiOperation({ summary: 'Get a user by id' })
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.usersService.findOne(tenantId, id);
  }

  @Post()
  @Permissions('users:write')
  @ApiOperation({ summary: 'Create a user in the current tenant' })
  create(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('roles') actorRoles: string[],
    @Body() dto: CreateUserDto,
  ) {
    return this.usersService.create(tenantId, actorId, actorRoles ?? [], dto);
  }

  @Patch(':id')
  @Permissions('users:write')
  @ApiOperation({ summary: 'Update a user' })
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('roles') actorRoles: string[],
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.usersService.update(tenantId, actorId, actorRoles ?? [], id, dto);
  }

  @Patch(':id/status')
  @Permissions('users:write')
  @ApiOperation({ summary: 'Change a user status' })
  setStatus(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('roles') actorRoles: string[],
    @Param('id') id: string,
    @Body() dto: SetStatusDto,
  ) {
    return this.usersService.setStatus(tenantId, actorId, actorRoles ?? [], id, dto);
  }

  @Patch(':id/roles')
  @Permissions('users:write')
  @ApiOperation({ summary: 'Replace a user role assignment' })
  assignRoles(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('roles') actorRoles: string[],
    @Param('id') id: string,
    @Body() dto: AssignRolesDto,
  ) {
    return this.usersService.assignRoles(tenantId, actorId, actorRoles ?? [], id, dto);
  }

  @Patch(':id/teams')
  @Permissions('users:write')
  @ApiOperation({ summary: 'Replace a user team assignment' })
  assignTeams(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: AssignTeamsDto,
  ) {
    return this.usersService.assignTeams(tenantId, actorId, id, dto);
  }

  @Delete(':id')
  @Permissions('users:delete')
  @ApiOperation({ summary: 'Delete a user' })
  remove(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @CurrentUser('roles') actorRoles: string[],
    @Param('id') id: string,
  ) {
    return this.usersService.remove(tenantId, actorId, actorRoles ?? [], id);
  }
}
