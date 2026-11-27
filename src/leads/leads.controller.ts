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
import { AuthenticatedUser, CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { LeadsService } from './leads.service';
import {
  AssignLeadDto,
  ConvertLeadDto,
  CreateLeadDto,
  DisqualifyLeadDto,
  LeadQueryDto,
  UpdateLeadDto,
} from './dto/leads.dto';

@ApiTags('Leads')
@Controller('leads')
export class LeadsController {
  constructor(private readonly leadsService: LeadsService) {}

  @Get()
  @Permissions('leads:read')
  @ApiOperation({ summary: 'List leads with search, filters, sorting and pagination' })
  findAll(@TenantId() tenantId: string, @Query() query: LeadQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.leadsService.findAll(tenantId, query, user);
  }

  @Get(':id')
  @Permissions('leads:read')
  @ApiOperation({ summary: 'Get a lead including recent score history' })
  findOne(@TenantId() tenantId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.leadsService.findOne(tenantId, id, user);
  }

  @Get(':id/scores')
  @Permissions('leads:read')
  @ApiOperation({ summary: 'Get lead score history' })
  scores(@TenantId() tenantId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.leadsService.scoreHistory(tenantId, id, user);
  }

  @Post()
  @Permissions('leads:write')
  @ApiOperation({ summary: 'Create a lead and calculate its initial rules-based score' })
  create(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Body() dto: CreateLeadDto) {
    return this.leadsService.create(tenantId, actorId, dto);
  }

  @Patch(':id')
  @Permissions('leads:write')
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateLeadDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.leadsService.update(tenantId, actorId, id, dto, user);
  }

  @Patch(':id/assign')
  @Permissions('leads:write')
  assign(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: AssignLeadDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.leadsService.assign(tenantId, actorId, id, dto, user);
  }

  @Post(':id/qualify')
  @Permissions('leads:write')
  qualify(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.leadsService.qualify(tenantId, actorId, id, user);
  }

  @Post(':id/disqualify')
  @Permissions('leads:write')
  disqualify(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: DisqualifyLeadDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.leadsService.disqualify(tenantId, actorId, id, dto, user);
  }

  @Post(':id/rescore')
  @Permissions('leads:write')
  rescore(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.leadsService.recalculate(tenantId, actorId, id, user);
  }

  @Post(':id/convert')
  @Permissions('leads:write')
  @ApiOperation({ summary: 'Convert a lead into a customer (and optionally a deal) atomically' })
  convert(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: ConvertLeadDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.leadsService.convert(tenantId, actorId, id, dto, user);
  }

  @Delete(':id')
  @Permissions('leads:delete')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.leadsService.remove(tenantId, actorId, id, user);
  }
}
