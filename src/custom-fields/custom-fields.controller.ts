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
import { CustomFieldEntity } from '@prisma/client';
import { AuthenticatedUser, CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { Permissions } from '@/common/decorators/access.decorator';
import { PaginationQueryDto } from '@/common/dto/pagination.dto';
import { CustomFieldsService } from './custom-fields.service';
import {
  CreateCustomFieldDto,
  CreateTagDto,
  CustomFieldQueryDto,
  SetValuesDto,
  UpdateCustomFieldDto,
  UpdateSettingsDto,
  UpdateTagDto,
} from './dto/custom-fields.dto';

@ApiTags('Custom Fields & Settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly customFieldsService: CustomFieldsService) {}

  @Get()
  @Permissions('settings:read')
  settings(@TenantId() tenantId: string) {
    return this.customFieldsService.settings(tenantId);
  }

  @Patch()
  @Permissions('settings:write')
  updateSettings(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Body() dto: UpdateSettingsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.customFieldsService.updateSettings(tenantId, actorId, dto, user);
  }
}

@ApiTags('Custom Fields & Settings')
@Controller('custom-fields')
export class CustomFieldsController {
  constructor(private readonly customFieldsService: CustomFieldsService) {}

  @Get()
  @Permissions('settings:read')
  fields(@TenantId() tenantId: string, @Query() query: CustomFieldQueryDto) {
    return this.customFieldsService.fields(tenantId, query);
  }

  @Get('values/:entity/:entityId')
  @Permissions('settings:read')
  values(
    @TenantId() tenantId: string,
    @Param('entity') entity: CustomFieldEntity,
    @Param('entityId') entityId: string,
  ) {
    return this.customFieldsService.getValues(tenantId, entity, entityId);
  }

  @Get(':id')
  @Permissions('settings:read')
  field(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.customFieldsService.findField(tenantId, id);
  }

  @Post('values')
  @Permissions('settings:write')
  @ApiOperation({ summary: 'Set custom field values on a supported entity' })
  setValues(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Body() dto: SetValuesDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.customFieldsService.setValues(tenantId, actorId, dto, user);
  }

  @Post()
  @Permissions('settings:write')
  createField(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Body() dto: CreateCustomFieldDto,
  ) {
    return this.customFieldsService.createField(tenantId, actorId, dto);
  }

  @Patch(':id')
  @Permissions('settings:write')
  updateField(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateCustomFieldDto,
  ) {
    return this.customFieldsService.updateField(tenantId, actorId, id, dto);
  }

  @Delete(':id')
  @Permissions('settings:write')
  removeField(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
  ) {
    return this.customFieldsService.removeField(tenantId, actorId, id);
  }
}

@ApiTags('Tags & Categories')
@Controller('tags')
export class TagsController {
  constructor(private readonly customFieldsService: CustomFieldsService) {}

  @Get()
  @Permissions('settings:read')
  tags(@TenantId() tenantId: string, @Query() query: PaginationQueryDto) {
    return this.customFieldsService.tags(tenantId, query);
  }

  @Get(':id')
  @Permissions('settings:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.customFieldsService.findTag(tenantId, id);
  }

  @Post()
  @Permissions('settings:write')
  create(@TenantId() tenantId: string, @Body() dto: CreateTagDto) {
    return this.customFieldsService.createTag(tenantId, dto);
  }

  @Patch(':id')
  @Permissions('settings:write')
  update(@TenantId() tenantId: string, @Param('id') id: string, @Body() dto: UpdateTagDto) {
    return this.customFieldsService.updateTag(tenantId, id, dto);
  }

  @Delete(':id')
  @Permissions('settings:write')
  remove(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.customFieldsService.removeTag(tenantId, id);
  }
}
