import { Body, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { Public } from '@/common/decorators/public.decorator';
import { CustomersService } from '@/customers/customers.service';
import { LeadsService } from '@/leads/leads.service';
import { DealsService } from '@/deals/deals.service';
import { CustomerQueryDto } from '@/customers/dto/customers.dto';
import { DealQueryDto } from '@/deals/dto/deals.dto';
import { CreateLeadDto, LeadQueryDto } from '@/leads/dto/leads.dto';
import { ApiKeyGuard, ApiKeyRequestContext, ApiKeyScopes } from './guards/api-key.guard';

@ApiTags('Business API')
@Public()
@UseGuards(ApiKeyGuard)
@Controller('external')
export class ExternalController {
  constructor(
    private readonly customers: CustomersService,
    private readonly leads: LeadsService,
    private readonly deals: DealsService,
  ) {}

  @Get('customers')
  @ApiKeyScopes('customers:read')
  @ApiOperation({ summary: 'List customers using an API key (x-api-key header)' })
  customersList(@Req() request: Request & { apiKey: ApiKeyRequestContext }, @Query() query: CustomerQueryDto) {
    return this.customers.findAll(request.apiKey.tenantId, query);
  }

  @Get('leads')
  @ApiKeyScopes('leads:read')
  leadsList(@Req() request: Request & { apiKey: ApiKeyRequestContext }, @Query() query: LeadQueryDto) {
    return this.leads.findAll(request.apiKey.tenantId, query);
  }

  @Post('leads')
  @ApiKeyScopes('leads:write')
  @ApiOperation({ summary: 'Create a lead from an external business system' })
  createLead(
    @Req() request: Request & { apiKey: ApiKeyRequestContext },
    @Body() dto: CreateLeadDto,
  ) {
    return this.leads.create(
      request.apiKey.tenantId,
      request.apiKey.createdById ?? '',
      dto,
    );
  }

  @Get('deals')
  @ApiKeyScopes('deals:read')
  dealsList(@Req() request: Request & { apiKey: ApiKeyRequestContext }, @Query() query: DealQueryDto) {
    return this.deals.findAll(request.apiKey.tenantId, query);
  }
}
