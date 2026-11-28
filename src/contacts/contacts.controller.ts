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
import { ContactsService } from './contacts.service';
import {
  ContactQueryDto,
  CreateContactDto,
  CreateContactWithCustomerDto,
  UpdateContactDto,
} from './dto/contacts.dto';

@ApiTags('Contacts')
@Controller('contacts')
export class ContactsController {
  constructor(private readonly contactsService: ContactsService) {}

  @Get()
  @Permissions('contacts:read')
  findAll(@TenantId() tenantId: string, @Query() query: ContactQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.contactsService.findAll(tenantId, query, user);
  }

  @Get(':id')
  @Permissions('contacts:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.contactsService.findOne(tenantId, id, user);
  }

  @Post()
  @Permissions('contacts:write')
  create(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Body() dto: CreateContactWithCustomerDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.contactsService.create(tenantId, actorId, dto.customerId, dto, user);
  }

  @Patch(':id')
  @Permissions('contacts:write')
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateContactDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.contactsService.update(tenantId, actorId, id, dto, user);
  }

  @Delete(':id')
  @Permissions('contacts:delete')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.contactsService.remove(tenantId, actorId, id, user);
  }
}

@ApiTags('Contacts')
@Controller('customers/:customerId/contacts')
export class CustomerContactsController {
  constructor(private readonly contactsService: ContactsService) {}

  @Get()
  @Permissions('contacts:read')
  @ApiOperation({ summary: 'List all contacts for a customer' })
  byCustomer(@TenantId() tenantId: string, @Param('customerId') customerId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.contactsService.findByCustomer(tenantId, customerId, user);
  }

  @Post()
  @Permissions('contacts:write')
  @ApiOperation({ summary: 'Add a contact to a customer' })
  create(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('customerId') customerId: string,
    @Body() dto: CreateContactDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.contactsService.create(tenantId, actorId, customerId, dto, user);
  }
}
