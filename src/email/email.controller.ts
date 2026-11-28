import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { EmailStatus } from '@prisma/client';
import { Request } from 'express';
import { Permissions } from '@/common/decorators/access.decorator';
import { AuthenticatedUser, CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { Public } from '@/common/decorators/public.decorator';
import { PaginationQueryDto } from '@/common/dto/pagination.dto';
import { ConfigService } from '@nestjs/config';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { EmailProviderStatusDto } from './dto/email.dto';
import { safeEqual } from '@/common/utils/crypto.util';
import { EmailService } from './email.service';
import {
  CreateEmailTemplateDto,
  SendEmailDto,
  UpdateEmailTemplateDto,
} from './dto/email.dto';

@ApiTags('Email')
@Controller('email')
export class EmailController {
  constructor(
    private readonly emailService: EmailService,
    private readonly config: ConfigService,
  ) {}

  @Post('send')
  @Permissions('email:send')
  @ApiOperation({ summary: 'Queue an email for background delivery' })
  send(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Body() dto: SendEmailDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.emailService.enqueue(tenantId, dto, actorId, user);
  }

  @Get('messages')
  @Permissions('email:read')
  @ApiOperation({ summary: 'List email messages' })
  messages(@TenantId() tenantId: string, @Query() query: PaginationQueryDto) {
    return this.emailService.findAll(tenantId, query);
  }

  @Get('templates')
  @Permissions('email:read')
  @ApiOperation({ summary: 'List email templates' })
  templates(@TenantId() tenantId: string, @Query() query: PaginationQueryDto) {
    return this.emailService.findAllTemplates(tenantId, query);
  }

  @Get('templates/:id')
  @Permissions('email:read')
  @ApiOperation({ summary: 'Get an email template' })
  template(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.emailService.findTemplate(tenantId, id);
  }

  @Post('templates')
  @Permissions('email:write')
  @ApiOperation({ summary: 'Create an email template' })
  createTemplate(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Body() dto: CreateEmailTemplateDto,
  ) {
    return this.emailService.createTemplate(tenantId, actorId, dto);
  }

  @Patch('templates/:id')
  @Permissions('email:write')
  @ApiOperation({ summary: 'Update an email template' })
  updateTemplate(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateEmailTemplateDto,
  ) {
    return this.emailService.updateTemplate(tenantId, actorId, id, dto);
  }

  @Delete('templates/:id')
  @Permissions('email:write')
  @ApiOperation({ summary: 'Delete an email template' })
  deleteTemplate(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @CurrentUser('id') actorId: string,
  ) {
    return this.emailService.removeTemplate(tenantId, id, actorId);
  }

  @Public()
  @Post('provider-status')
  @ApiOperation({ summary: 'Provider delivery-status callback (shared-secret protected)' })
  async providerStatus(
    @Headers('x-webhook-secret') secret: string,
    @Body() body: EmailProviderStatusDto,
  ) {
    if (!secret || !safeEqual(secret, this.config.get<string>('auth.webhookSecret') ?? '')) {
      throw new UnauthorizedException('Invalid webhook secret.');
    }
    const allowed = Object.values(EmailStatus);
    if (!allowed.includes(body.status as EmailStatus)) {
      throw new BadRequestException('Unknown email status.');
    }
    await this.emailService.handleDeliveryStatus(
      body.tenantId,
      body.providerMessageId,
      body.status as EmailStatus,
    );
    return { received: true };
  }
}
