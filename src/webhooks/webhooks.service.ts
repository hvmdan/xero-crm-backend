import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { Job } from 'bullmq';
import { randomUUID } from 'crypto';
import { DeliveryStatus, Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EventBusService, DomainEvent } from '@/common/events/event-bus.service';
import { QueueService } from '@/queue/queue.service';
import { JOBS, QUEUES } from '@/queue/queue.constants';
import { randomToken, safeEqual, signPayload } from '@/common/utils/crypto.util';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { CreateWebhookDto, DeliveryQueryDto, UpdateWebhookDto, WebhookQueryDto } from './dto/webhooks.dto';

export interface WebhookJobData {
  tenantId: string;
  deliveryId: string;
}

@Injectable()
export class WebhooksService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBusService,
    private readonly queue: QueueService,
  ) {}

  onModuleInit(): void {
    this.events.onAny((event: DomainEvent) => {
      void this.dispatch(event.tenantId, event.type, {
        entityType: event.entityType,
        entityId: event.entityId,
        actorId: event.actorId,
        occurredAt: event.occurredAt,
        ...((event.payload as Record<string, unknown>) ?? {}),
      });
    });
  }

  async findAll(tenantId: string, query: WebhookQueryDto) {
    const where: Prisma.WebhookWhereInput = {
      tenantId,
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.webhook.findMany({
        where,
        select: {
          id: true,
          tenantId: true,
          name: true,
          url: true,
          events: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { deliveries: true } },
        },
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.webhook.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string) {
    const webhook = await this.prisma.webhook.findFirst({
      where: { id, tenantId },
      select: {
        id: true,
        tenantId: true,
        name: true,
        url: true,
        events: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!webhook) throw new NotFoundException('Webhook not found.');
    return webhook;
  }

  async create(tenantId: string, actorId: string, dto: CreateWebhookDto) {
    const secret = dto.secret ?? randomToken(32);
    const webhook = await this.prisma.webhook.create({
      data: {
        tenantId,
        name: dto.name,
        url: dto.url,
        events: dto.events,
        secret,
        createdById: actorId,
      },
      select: {
        id: true,
        tenantId: true,
        name: true,
        url: true,
        events: true,
        status: true,
        secret: true,
        createdAt: true,
      },
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Webhook', entityId: webhook.id });
    return webhook; // secret is returned once, on creation only
  }

  async update(tenantId: string, actorId: string, id: string, dto: UpdateWebhookDto) {
    await this.findOne(tenantId, id);
    const webhook = await this.prisma.webhook.update({
      where: { id },
      data: {
        name: dto.name,
        url: dto.url,
        events: dto.events,
        status: dto.status,
        ...(dto.secret ? { secret: dto.secret } : {}),
      },
      select: { id: true, name: true, url: true, events: true, status: true, updatedAt: true },
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Webhook', entityId: id });
    return webhook;
  }

  async dispatch(tenantId: string, event: string, payload: Record<string, unknown>): Promise<number> {
    const webhooks = await this.prisma.webhook.findMany({
      where: { tenantId, status: 'ACTIVE', events: { has: event } },
      select: { id: true },
    });
    for (const webhook of webhooks) {
      const delivery = await this.prisma.webhookDelivery.create({
        data: {
          tenantId,
          webhookId: webhook.id,
          event,
          payload: payload as Prisma.InputJsonValue,
          status: DeliveryStatus.PENDING,
        },
      });
      try {
        await this.queue.add(QUEUES.WEBHOOKS, JOBS.DELIVER_WEBHOOK, {
          tenantId,
          deliveryId: delivery.id,
        } as WebhookJobData);
      } catch (error) {
        // A delivery record stuck in PENDING would never be attempted or
        // visible as a failure, so record the enqueue error explicitly.
        await this.prisma.webhookDelivery.update({
          where: { id: delivery.id },
          data: {
            status: DeliveryStatus.FAILED,
            error: `Could not enqueue delivery: ${(error as Error).message}`.slice(0, 1000),
          },
        });
      }
    }
    return webhooks.length;
  }

  async deliveries(tenantId: string, query: DeliveryQueryDto) {
    const where: Prisma.WebhookDeliveryWhereInput = {
      tenantId,
      ...(query.webhookId ? { webhookId: query.webhookId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.webhookDelivery.findMany({
        where,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.webhookDelivery.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async delivery(tenantId: string, id: string) {
    const delivery = await this.prisma.webhookDelivery.findFirst({ where: { id, tenantId } });
    if (!delivery) throw new NotFoundException('Webhook delivery not found.');
    return delivery;
  }

  async retryDelivery(tenantId: string, actorId: string, id: string) {
    const delivery = await this.delivery(tenantId, id);
    if (delivery.status === DeliveryStatus.SUCCESS) {
      throw new BadRequestException('Successful deliveries cannot be retried.');
    }
    await this.prisma.webhookDelivery.update({
      where: { id },
      // A manual retry grants a fresh retry budget instead of inheriting the
      // attempts from the previous failed run.
      data: { status: DeliveryStatus.PENDING, attempts: 0, nextRetryAt: null, error: null },
    });
    try {
      await this.queue.add(QUEUES.WEBHOOKS, JOBS.DELIVER_WEBHOOK, {
        tenantId,
        deliveryId: id,
      } as WebhookJobData);
    } catch (error) {
      const message = (error as Error).message;
      await this.prisma.webhookDelivery.update({
        where: { id },
        data: { status: DeliveryStatus.FAILED, error: `Retry enqueue failed: ${message}`, nextRetryAt: null },
      });
      throw error;
    }
    await this.audit.record({ tenantId, actorId, action: 'WEBHOOK_DELIVERY', entityType: 'WebhookDelivery', entityId: id });
    return { retried: true };
  }

  /** BullMQ worker handler with signed payload and retry bookkeeping. */
  async processDelivery(job: Job<WebhookJobData>): Promise<void> {
    const { tenantId, deliveryId } = job.data;
    const delivery = await this.prisma.webhookDelivery.findFirst({ where: { id: deliveryId, tenantId } });
    if (
      !delivery ||
      (delivery.status !== DeliveryStatus.PENDING && delivery.status !== DeliveryStatus.RETRYING)
    ) {
      return;
    }
    const webhook = await this.prisma.webhook.findFirst({ where: { id: delivery.webhookId, tenantId } });
    if (!webhook) throw new Error('Webhook no longer exists.');
    if (webhook.status !== 'ACTIVE') {
      await this.prisma.webhookDelivery.update({
        where: { id: deliveryId },
        data: {
          status: DeliveryStatus.FAILED,
          error: 'Webhook subscription is inactive.',
          nextRetryAt: null,
        },
      });
      return;
    }

    const rawBody = JSON.stringify({
      id: delivery.id,
      event: delivery.event,
      createdAt: delivery.createdAt.toISOString(),
      data: delivery.payload,
    });
    const signature = signPayload(rawBody, webhook.secret);

    try {
      const response = await fetch(webhook.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CRM-Signature': signature,
          'X-CRM-Event': delivery.event,
          'X-CRM-Delivery': delivery.id,
        },
        body: rawBody,
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error(`Endpoint returned ${response.status}`);
      await this.prisma.webhookDelivery.update({
        where: { id: deliveryId },
        data: {
          status: DeliveryStatus.SUCCESS,
          responseCode: response.status,
          responseBody: (await response.text()).slice(0, 2000),
          deliveredAt: new Date(),
          attempts: { increment: 1 },
          nextRetryAt: null,
          error: null,
        },
      });
      await this.audit.record({
        tenantId,
        action: 'WEBHOOK_DELIVERY',
        entityType: 'WebhookDelivery',
        entityId: deliveryId,
        changes: { status: 'SUCCESS' },
      });
    } catch (error) {
      const err = error as Error;
      const attempts = delivery.attempts + 1;
      const failed = attempts >= 5;
      await this.prisma.webhookDelivery.update({
        where: { id: deliveryId },
        data: {
          status: failed ? DeliveryStatus.FAILED : DeliveryStatus.RETRYING,
          attempts,
          error: err.message.slice(0, 1000),
          // Align the informational retry time with BullMQ's exponential
          // backoff (5s, 10s, 20s, 40s) for the next attempt.
          nextRetryAt: failed ? null : new Date(Date.now() + 5000 * 2 ** (attempts - 1)),
        },
      });
      throw err;
    }
  }

  /**
   * Inbound receiver. The signing secret always comes from the tenant's stored
   * subscription — never from a caller-supplied header.
   */
  async receiveInbound(
    tenantId: string,
    signature: string | undefined,
    rawBody: string,
    event: string,
    payload: unknown,
  ) {
    const subscriptions = await this.prisma.webhook.findMany({
      where: { tenantId, status: 'ACTIVE', events: { has: event } },
      select: { id: true, secret: true },
    });
    if (!subscriptions.length) {
      throw new NotFoundException('No active webhook subscription is registered for this event.');
    }
    // A tenant may subscribe more than one endpoint to the same event. Accept
    // the payload when any active subscription's secret signed it.
    const validSignature =
      Boolean(signature) &&
      subscriptions.some((subscription) =>
        safeEqual(signature as string, signPayload(rawBody, subscription.secret)),
      );
    if (!validSignature) {
      throw new BadRequestException('Invalid webhook signature.');
    }

    const eventId = randomUUID();
    await this.audit.record({
      tenantId,
      action: 'CREATE',
      entityType: 'IncomingWebhook',
      entityId: eventId,
      changes: { event, payload: payload as Record<string, unknown> },
    });

    // Actual processing: activate MANUAL workflows subscribed to this inbound
    // event and publish a domain event for any other in-process consumers.
    const workflows = await this.prisma.workflow.findMany({
      where: {
        tenantId,
        status: 'ACTIVE',
        trigger: 'MANUAL',
        triggerConfig: { path: ['inboundEvent'], equals: event },
      },
      select: { id: true },
    });
    for (const workflow of workflows) {
      const execution = await this.prisma.workflowExecution.create({
        data: {
          tenantId,
          workflowId: workflow.id,
          status: 'RUNNING',
          triggerEntityType: 'IncomingWebhook',
          triggerEntityId: eventId,
          payload: { event, body: payload } as Prisma.InputJsonValue,
        },
      });
      await this.queue.add(QUEUES.WORKFLOWS, JOBS.RUN_WORKFLOW, {
        tenantId,
        executionId: execution.id,
      } as { tenantId: string; executionId: string });
    }
    this.events.emit({
      type: `webhook.inbound.${event}`,
      tenantId,
      entityType: 'IncomingWebhook',
      entityId: eventId,
      payload: { event, body: payload },
    });
    return { received: true, event, id: eventId, workflowsTriggered: workflows.length };
  }

  async remove(tenantId: string, actorId: string, id: string) {
    await this.findOne(tenantId, id);
    await this.prisma.webhook.delete({ where: { id } });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Webhook', entityId: id });
    return { deleted: true };
  }
}
