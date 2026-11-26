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
import { TeamsService } from './teams.service';
import { AddMemberDto, CreateTeamDto, TeamQueryDto, UpdateTeamDto } from './dto/teams.dto';

@ApiTags('Teams')
@Controller('teams')
export class TeamsController {
  constructor(private readonly teamsService: TeamsService) {}

  @Get()
  @Permissions('teams:read')
  findAll(@TenantId() tenantId: string, @Query() query: TeamQueryDto) {
    return this.teamsService.findAll(tenantId, query);
  }

  @Get(':id')
  @Permissions('teams:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.teamsService.findOne(tenantId, id);
  }

  @Post()
  @Permissions('teams:write')
  create(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Body() dto: CreateTeamDto) {
    return this.teamsService.create(tenantId, actorId, dto);
  }

  @Patch(':id')
  @Permissions('teams:write')
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateTeamDto,
  ) {
    return this.teamsService.update(tenantId, actorId, id, dto);
  }

  @Post(':id/members')
  @Permissions('teams:write')
  addMember(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: AddMemberDto,
  ) {
    return this.teamsService.addMember(tenantId, actorId, id, dto);
  }

  @Delete(':id/members/:userId')
  @Permissions('teams:write')
  removeMember(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Param('userId') userId: string,
  ) {
    return this.teamsService.removeMember(tenantId, actorId, id, userId);
  }

  @Delete(':id')
  @Permissions('teams:delete')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string) {
    return this.teamsService.remove(tenantId, actorId, id);
  }
}
