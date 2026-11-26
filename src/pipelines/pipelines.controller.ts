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
import { PipelinesService } from './pipelines.service';
import {
  CreatePipelineDto,
  CreateStageDto,
  PipelineQueryDto,
  ReorderStagesDto,
  UpdatePipelineDto,
  UpdateStageDto,
} from './dto/pipelines.dto';

@ApiTags('Pipelines')
@Controller('pipelines')
export class PipelinesController {
  constructor(private readonly pipelinesService: PipelinesService) {}

  @Get()
  @Permissions('pipelines:read')
  findAll(@TenantId() tenantId: string, @Query() query: PipelineQueryDto) {
    return this.pipelinesService.findAll(tenantId, query);
  }

  @Get(':id')
  @Permissions('pipelines:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.pipelinesService.findOne(tenantId, id);
  }

  @Post()
  @Permissions('pipelines:write')
  create(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Body() dto: CreatePipelineDto) {
    return this.pipelinesService.create(tenantId, actorId, dto);
  }

  @Patch(':id')
  @Permissions('pipelines:write')
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdatePipelineDto,
  ) {
    return this.pipelinesService.update(tenantId, actorId, id, dto);
  }

  @Post(':id/set-default')
  @Permissions('pipelines:write')
  setDefault(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string) {
    return this.pipelinesService.setDefault(tenantId, actorId, id);
  }

  @Delete(':id')
  @Permissions('pipelines:delete')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string) {
    return this.pipelinesService.remove(tenantId, actorId, id);
  }

  @Post(':id/stages')
  @Permissions('pipelines:write')
  @ApiOperation({ summary: 'Add a customizable stage to a pipeline' })
  createStage(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: CreateStageDto,
  ) {
    return this.pipelinesService.createStage(tenantId, actorId, id, dto);
  }

  @Patch(':id/stages/:stageId')
  @Permissions('pipelines:write')
  updateStage(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Param('stageId') stageId: string,
    @Body() dto: UpdateStageDto,
  ) {
    return this.pipelinesService.updateStage(tenantId, actorId, id, stageId, dto);
  }

  @Delete(':id/stages/:stageId')
  @Permissions('pipelines:delete')
  removeStage(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Param('stageId') stageId: string,
  ) {
    return this.pipelinesService.removeStage(tenantId, actorId, id, stageId);
  }

  @Post(':id/stages/reorder')
  @Permissions('pipelines:write')
  reorderStages(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: ReorderStagesDto,
  ) {
    return this.pipelinesService.reorderStages(tenantId, actorId, id, dto);
  }
}
