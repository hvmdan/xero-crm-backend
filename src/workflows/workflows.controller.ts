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
import { WorkflowsService } from './workflows.service';
import {
  CreateWorkflowDto,
  ExecutionQueryDto,
  TriggerWorkflowDto,
  UpdateWorkflowDto,
  WorkflowQueryDto,
} from './dto/workflows.dto';

@ApiTags('Workflows')
@Controller('workflows')
export class WorkflowsController {
  constructor(private readonly workflowsService: WorkflowsService) {}

  @Get()
  @Permissions('workflows:read')
  findAll(@TenantId() tenantId: string, @Query() query: WorkflowQueryDto) {
    return this.workflowsService.findAll(tenantId, query);
  }

  @Get('executions')
  @Permissions('workflows:read')
  @ApiOperation({ summary: 'List workflow executions including failures' })
  executions(@TenantId() tenantId: string, @Query() query: ExecutionQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.workflowsService.executions(tenantId, query, user);
  }

  @Get('executions/:id')
  @Permissions('workflows:read')
  execution(@TenantId() tenantId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.workflowsService.execution(tenantId, id, user);
  }

  @Post('executions/:id/retry')
  @Permissions('workflows:write')
  retry(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.workflowsService.retry(tenantId, actorId, id, user);
  }

  @Get(':id')
  @Permissions('workflows:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.workflowsService.findOne(tenantId, id);
  }

  @Post()
  @Permissions('workflows:write')
  create(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Body() dto: CreateWorkflowDto) {
    return this.workflowsService.create(tenantId, actorId, dto);
  }

  @Patch(':id')
  @Permissions('workflows:write')
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateWorkflowDto,
  ) {
    return this.workflowsService.update(tenantId, actorId, id, dto);
  }

  @Post(':id/trigger')
  @Permissions('workflows:write')
  @ApiOperation({ summary: 'Manually trigger a workflow (also used for SCHEDULE triggers)' })
  trigger(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: TriggerWorkflowDto,
  ) {
    return this.workflowsService.trigger(tenantId, actorId, id, dto);
  }

  @Delete(':id')
  @Permissions('workflows:delete')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string) {
    return this.workflowsService.remove(tenantId, actorId, id);
  }
}
