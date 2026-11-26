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
import { CustomersService } from './customers.service';
import {
  AssignCustomerDto,
  CreateCustomerDto,
  CustomerQueryDto,
  SetCustomerTagsDto,
  UpdateCustomerDto,
} from './dto/customers.dto';

@ApiTags('Customers')
@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get()
  @Permissions('customers:read')
  @ApiOperation({ summary: 'List customers with search, filters, sorting and pagination' })
  findAll(@TenantId() tenantId: string, @Query() query: CustomerQueryDto) {
    return this.customersService.findAll(tenantId, query);
  }

  @Get(':id')
  @Permissions('customers:read')
  @ApiOperation({ summary: 'Get a customer with contacts and related counts' })
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.customersService.findOne(tenantId, id);
  }

  @Get(':id/history')
  @Permissions('customers:read')
  @ApiOperation({ summary: 'Get the combined communication timeline for a customer' })
  history(@TenantId() tenantId: string, @Param('id') id: string, @Query('limit') limit?: string) {
    return this.customersService.history(tenantId, id, { limit: Number(limit) || 50 });
  }

  @Post()
  @Permissions('customers:write')
  create(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Body() dto: CreateCustomerDto) {
    return this.customersService.create(tenantId, actorId, dto);
  }

  @Patch(':id')
  @Permissions('customers:write')
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.customersService.update(tenantId, actorId, id, dto);
  }

  @Patch(':id/assign')
  @Permissions('customers:write')
  assign(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: AssignCustomerDto,
  ) {
    return this.customersService.assign(tenantId, actorId, id, dto);
  }

  @Patch(':id/tags')
  @Permissions('customers:write')
  setTags(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: SetCustomerTagsDto,
  ) {
    return this.customersService.setTags(tenantId, actorId, id, dto);
  }

  @Delete(':id')
  @Permissions('customers:delete')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string) {
    return this.customersService.remove(tenantId, actorId, id);
  }
}
