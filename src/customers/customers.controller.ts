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
  findAll(@TenantId() tenantId: string, @Query() query: CustomerQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.customersService.findAll(tenantId, query, user);
  }

  @Get(':id')
  @Permissions('customers:read')
  @ApiOperation({ summary: 'Get a customer with contacts and related counts' })
  findOne(@TenantId() tenantId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.customersService.findOne(tenantId, id, user);
  }

  @Get(':id/history')
  @Permissions('customers:read')
  @ApiOperation({ summary: 'Get the combined communication timeline for a customer' })
  history(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
  ) {
    return this.customersService.history(tenantId, id, { limit: Number(limit) || 50 }, user);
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
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.customersService.update(tenantId, actorId, id, dto, user);
  }

  @Patch(':id/assign')
  @Permissions('customers:write')
  assign(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: AssignCustomerDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.customersService.assign(tenantId, actorId, id, dto, user);
  }

  @Patch(':id/tags')
  @Permissions('customers:write')
  setTags(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: SetCustomerTagsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.customersService.setTags(tenantId, actorId, id, dto, user);
  }

  @Delete(':id')
  @Permissions('customers:delete')
  remove(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.customersService.remove(tenantId, actorId, id, user);
  }
}
