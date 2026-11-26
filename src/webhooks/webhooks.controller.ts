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
import { Request } from 'express';
import { Permissions } from '@/common/decorators/access.decorator';
import { CurrentUser, TenantId } from '@/common/decorators/current-user.decorator';
import { WebhooksService } from './webhooks.service';
import { CreateWebhookDto, DeliveryQueryDto, UpdateWebhookDto, WebhookQueryDto } from './dto/webhooks.dto';

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @Get()
  @Permissions('webhooks:read')
  findAll(@TenantId() tenantId: string, @Query() query: WebhookQueryDto) {
    return this.webhooksService.findAll(tenantId, query);
  }

  @Get('deliveries')
  @Permissions('webhooks:read')
  @ApiOperation({ summary: 'List webhook delivery attempts and logs' })
  deliveries(@TenantId() tenantId: string, @Query() query: DeliveryQueryDto) {
    return this.webhooksService.deliveries(tenantId, query);
  }

  @Post('deliveries/:id/retry')
  @Permissions('webhooks:write')
  retry(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
  ) {
    return this.webhooksService.retryDelivery(tenantId, actorId, id);
  }

  @Get(':id')
  @Permissions('webhooks:read')
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.webhooksService.findOne(tenantId, id);
  }

  @Post()
  @Permissions('webhooks:write')
  @ApiOperation({ summary: 'Create an event subscription with a signing secret' })
  create(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Body() dto: CreateWebhookDto) {
    return this.webhooksService.create(tenantId, actorId, dto);
  }

  @Patch(':id')
  @Permissions('webhooks:write')
  update(
    @TenantId() tenantId: string,
    @CurrentUser('id') actorId: string,
    @Param('id') id: string,
    @Body() dto: UpdateWebhookDto,
  ) {
    return this.webhooksService.update(tenantId, actorId, id, dto);
  }

  @Delete(':id')
  @Permissions('webhooks:write')
  remove(@TenantId() tenantId: string, @CurrentUser('id') actorId: string, @Param('id') id: string) {
    return this.webhooksService.remove(tenantId, actorId, id);
  }

  @Post('inbound/:event')
  @Permissions('webhooks:write')
  @ApiOperation({ summary: 'Signed inbound webhook receiver for third-party integrations' })
  inbound(
    @TenantId() tenantId: string,
    @Param('event') event: string,
    @Headers('x-webhook-signature') signature: string,
    @Headers('x-webhook-id') eventId: string | undefined,
    @Headers('x-webhook-timestamp') timestamp: string | undefined,
    @Body() body: unknown,
    @Req() request: Request & { rawBody?: Buffer },
  ) {
    const raw = request.rawBody ?? Buffer.from(JSON.stringify(body));
    return this.webhooksService.receiveInbound(
      tenantId,
      signature,
      raw.toString('utf8'),
      event,
      body,
      eventId || timestamp ? { id: eventId, timestamp } : undefined,
    );
  }
}
