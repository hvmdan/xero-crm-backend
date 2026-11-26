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
import { DealsService } from './deals.service';
import {
  AssignDealDto,
  CloseDealDto,
  CreateDealDto,
  DealQueryDto,
  MoveStageDto,
  UpdateDealDto,
} from './dto/deals.dto';

@ApiTags('Deals')
@Controller('deals')
export class DealsController {
  constructor(private readonly dealsService: DealsService) {}

  @Get()
  @Permissions('deals:read')
  @ApiOperation({ summary: 'List deals with filters, sorting and pagination' })
  findAll(@TenantId() tenantId: string, @Query() query: DealQueryDto) {
    return this.dealsService.findAll(tenantId, query);
  }

  @Get(':id')
  @Permissions('deals:read')
  @ApiOperation({ summary: 'Get a deal with stage history' })
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.dealsService.findOne(tenantId, id);
  }

  @Get(':id/history')
  @Permissions('deals:read')
  history(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.dealsService.history(tenantId, id);
  }

  @Post()
  @Permissions('deals:write')
  create(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Body() dto: CreateDealDto) {
    return this.dealsService.create(tenantId, actorId, dto);
  }

  @Patch(':id')
  @Permissions('deals:write')
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateDealDto,
  ) {
    return this.dealsService.update(tenantId, actorId, id, dto);
  }

  @Post(':id/move-stage')
  @Permissions('deals:write')
  @ApiOperation({ summary: 'Move a deal to another stage and record history' })
  moveStage(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: MoveStageDto,
  ) {
    return this.dealsService.moveStage(tenantId, actorId, id, dto);
  }

  @Post(':id/win')
  @Permissions('deals:write')
  closeWon(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: CloseDealDto,
  ) {
    return this.dealsService.close(tenantId, actorId, id, true, dto.note);
  }

  @Post(':id/lose')
  @Permissions('deals:write')
  closeLost(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: CloseDealDto,
  ) {
    return this.dealsService.close(tenantId, actorId, id, false, dto.note);
  }

  @Patch(':id/assign')
  @Permissions('deals:write')
  assign(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: AssignDealDto,
  ) {
    return this.dealsService.assign(tenantId, actorId, id, dto);
  }

  @Delete(':id')
  @Permissions('deals:delete')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string) {
    return this.dealsService.remove(tenantId, actorId, id);
  }
}
