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
import { DepartmentsService } from './departments.service';
import { CreateDepartmentDto, DepartmentQueryDto, UpdateDepartmentDto } from './dto/departments.dto';

@ApiTags('Departments')
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departmentsService: DepartmentsService) {}

  @Get()
  @Permissions('departments:read')
  findAll(@TenantId() tenantId: string, @Query() query: DepartmentQueryDto) {
    return this.departmentsService.findAll(tenantId, query);
  }

  @Get('tree')
  @Permissions('departments:read')
  tree(@TenantId() tenantId: string) {
    return this.departmentsService.tree(tenantId);
  }

  @Get(':id')
  @Permissions('departments:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.departmentsService.findOne(tenantId, id);
  }

  @Post()
  @Permissions('departments:write')
  create(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Body() dto: CreateDepartmentDto,
  ) {
    return this.departmentsService.create(tenantId, actorId, dto);
  }

  @Patch(':id')
  @Permissions('departments:write')
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateDepartmentDto,
  ) {
    return this.departmentsService.update(tenantId, actorId, id, dto);
  }

  @Delete(':id')
  @Permissions('departments:delete')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string) {
    return this.departmentsService.remove(tenantId, actorId, id);
  }
}
