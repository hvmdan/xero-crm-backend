import { Body, Controller, Get, Headers, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '@/common/decorators/access.decorator';
import { AuthenticatedUser, CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { Public } from '@/common/decorators/public.decorator';
import { WhatsAppService } from './whatsapp.service';
import { SendWhatsAppDto, WhatsAppQueryDto, WhatsAppStatusDto } from './dto/whatsapp.dto';
import { Request } from 'express';

@ApiTags('WhatsApp')
@Controller('whatsapp')
export class WhatsAppController {
  constructor(private readonly whatsappService: WhatsAppService) {}

  @Post('messages')
  @Permissions('whatsapp:send')
  @ApiOperation({ summary: 'Queue an outbound WhatsApp message (Business Cloud API)' })
  send(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Body() dto: SendWhatsAppDto, @CurrentUser() user: AuthenticatedUser) {
    return this.whatsappService.send(tenantId, actorId, dto, user);
  }

  @Get('messages')
  @Permissions('whatsapp:read')
  findAll(@TenantId() tenantId: string, @Query() query: WhatsAppQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.whatsappService.findAll(tenantId, query, user);
  }

  @Get('messages/:id')
  @Permissions('whatsapp:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.whatsappService.findOne(tenantId, id, user);
  }

  @Patch('messages/:id/status')
  @Permissions('whatsapp:send')
  @ApiOperation({ summary: 'Update the status of an outbound WhatsApp message' })
  updateStatus(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Body() dto: WhatsAppStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.whatsappService.updateStatus(tenantId, id, dto.status, user);
  }

  @Public()
  @Get('webhook')
  @ApiOperation({ summary: 'Meta webhook verification handshake' })
  verify(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
  ) {
    return this.whatsappService.verifyWebhook(mode, token, challenge);
  }

  @Public()
  @Post('webhook')
  @ApiOperation({ summary: 'Inbound messages and delivery receipts' })
  async webhook(
    @Body() body: Record<string, unknown>,
    @Headers('x-hub-signature-256') signature: string,
    @Req() request: Request & { rawBody?: Buffer },
  ) {
    await this.whatsappService.verifyInboundSignature(
      request.rawBody ?? Buffer.from(JSON.stringify(body)),
      signature,
      body,
    );
    return this.whatsappService.handleWebhook(body);
  }
}
