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
import { TasksService } from './tasks.service';
import { CreateReminderDto, CreateTaskDto, TaskQueryDto, UpdateTaskDto } from './dto/tasks.dto';

@ApiTags('Tasks')
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Get()
  @Permissions('tasks:read')
  @ApiOperation({ summary: 'List tasks including pending, completed and overdue' })
  findAll(@TenantId() tenantId: string, @Query() query: TaskQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.tasksService.findAll(tenantId, query, user);
  }

  @Get(':id')
  @Permissions('tasks:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.tasksService.findOne(tenantId, id, user);
  }

  @Post()
  @Permissions('tasks:write')
  create(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Body() dto: CreateTaskDto, @CurrentUser() user: AuthenticatedUser) {
    return this.tasksService.create(tenantId, actorId, dto, user);
  }

  @Patch(':id')
  @Permissions('tasks:write')
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateTaskDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.tasksService.update(tenantId, actorId, id, dto, user);
  }

  @Post(':id/complete')
  @Permissions('tasks:write')
  complete(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.tasksService.complete(tenantId, actorId, id, user);
  }

  @Post(':id/reminders')
  @Permissions('tasks:write')
  @ApiOperation({ summary: 'Schedule a reminder via BullMQ' })
  addReminder(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: CreateReminderDto,
  ) {
    return this.tasksService.addReminder(tenantId, actorId, id, dto);
  }

  @Delete(':id/reminders/:reminderId')
  @Permissions('tasks:write')
  removeReminder(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Param('reminderId') reminderId: string,
  ) {
    return this.tasksService.removeReminder(tenantId, actorId, id, reminderId);
  }

  @Delete(':id')
  @Permissions('tasks:delete')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.tasksService.remove(tenantId, actorId, id, user);
  }
}
