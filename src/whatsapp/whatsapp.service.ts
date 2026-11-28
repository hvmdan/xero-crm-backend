import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'crypto';
import { Job } from 'bullmq';
import { IntegrationProvider, Prisma, WhatsAppDirection, WhatsAppStatus } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { QueueService } from '@/queue/queue.service';
import { JOBS, QUEUES } from '@/queue/queue.constants';
import { decrypt, safeEqual } from '@/common/utils/crypto.util';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { addVisibility, relatedVisibilityWhere, visibleParentWhere } from '@/common/visibility/visibility.util';

import { SendWhatsAppDto, WhatsAppQueryDto } from './dto/whatsapp.dto';

export interface WhatsAppJobData {
  tenantId: string;
  messageId: string;
}

const STATUS_MAP: Record<string, WhatsAppStatus> = {
  sent: WhatsAppStatus.SENT,
  delivered: WhatsAppStatus.DELIVERED,
  read: WhatsAppStatus.READ,
  failed: WhatsAppStatus.FAILED,
};

@Injectable()
export class WhatsAppService {
  private readonly logger = new Logger(WhatsAppService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
  ) {}

  async send(tenantId: string, actorId: string, dto: SendWhatsAppDto, user?: AuthenticatedUser) {
    if (dto.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, tenantId, ...visibleParentWhere(user, 'customer') },
      });
      if (!customer) throw new BadRequestException('Customer is invalid.');
    }
    const message = await this.prisma.whatsAppMessage.create({
      data: {
        tenantId,
        to: dto.to,
        direction: WhatsAppDirection.OUTBOUND,
        templateName: dto.templateName,
        content: dto.content as Prisma.InputJsonValue,
        customerId: dto.customerId,
        createdById: actorId,
        status: WhatsAppStatus.QUEUED,
      },
    });
    await this.queue.add(QUEUES.WHATSAPP, JOBS.SEND_WHATSAPP, {
      tenantId,
      messageId: message.id,
    } as WhatsAppJobData);
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'WhatsAppMessage', entityId: message.id });
    return message;
  }

  /** Manually reconcile a message status from a provider receipt. */
  async updateStatus(tenantId: string, id: string, status: string, user?: AuthenticatedUser) {
    const mapped = STATUS_MAP[status.toLowerCase()];
    if (!mapped) throw new BadRequestException('Unknown WhatsApp status.');
    const message = await this.prisma.whatsAppMessage.findFirst({ where: { id, tenantId, ...(relatedVisibilityWhere(user, ['customer'], 'createdById') as Prisma.WhatsAppMessageWhereInput) } });
    if (!message) throw new NotFoundException('WhatsApp message not found.');
    const updated = await this.prisma.whatsAppMessage.update({
      where: { id },
      data: { status: mapped },
    });
    await this.audit.record({
      tenantId,
      actorId: id,
      action: 'UPDATE',
      entityType: 'WhatsAppMessage',
      entityId: id,
      changes: { status: mapped },
    });
    return updated;
  }

  async findAll(tenantId: string, query: WhatsAppQueryDto, user?: AuthenticatedUser) {
    const where: Prisma.WhatsAppMessageWhereInput = {
      tenantId,
      ...(query.to ? { to: query.to } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
    };
    addVisibility(where, relatedVisibilityWhere(user, ['customer'], 'createdById'));
    const [items, total] = await Promise.all([
      this.prisma.whatsAppMessage.findMany({
        where,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.whatsAppMessage.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string, user?: AuthenticatedUser) {
    const message = await this.prisma.whatsAppMessage.findFirst({ where: { id, tenantId, ...(relatedVisibilityWhere(user, ['customer'], 'createdById') as Prisma.WhatsAppMessageWhereInput) } });
    if (!message) throw new NotFoundException('WhatsApp message not found.');
    return message;
  }

  private buildGraphPayload(message: {
    templateName: string | null;
    content: Prisma.JsonValue;
    to: string;
  }): Record<string, unknown> {
    const content = (message.content ?? {}) as Record<string, unknown>;
    if (message.templateName) {
      return {
        messaging_product: 'whatsapp',
        to: message.to,
        type: 'template',
        template: {
          name: message.templateName,
          language: content.language ?? { code: 'en' },
          components: content.components ?? [],
        },
      };
    }
    return {
      messaging_product: 'whatsapp',
      to: message.to,
      type: 'text',
      text: { body: String(content.body ?? ''), preview_url: false },
    };
  }

  /** Resolves the tenant's own encrypted credentials before falling back to global env config. */
  private async tenantCredentials(tenantId: string): Promise<{ token?: string; phoneNumberId?: string; appSecret?: string }> {
    const integration = await this.prisma.integration.findFirst({
      where: { tenantId, provider: IntegrationProvider.WHATSAPP_CLOUD, status: 'ACTIVE' },
      select: { credentials: true, config: true },
    });
    if (!integration?.credentials) return {};
    try {
      const parsed = JSON.parse(
        decrypt(integration.credentials, this.config.get<string>('auth.encryptionKey') ?? ''),
      ) as Record<string, unknown>;
      const config = (integration.config ?? {}) as Record<string, unknown>;
      return {
        token: typeof parsed.accessToken === 'string' ? parsed.accessToken : undefined,
        phoneNumberId:
          typeof parsed.phoneNumberId === 'string'
            ? parsed.phoneNumberId
            : typeof config.phoneNumberId === 'string'
              ? config.phoneNumberId
              : undefined,
        appSecret: typeof parsed.appSecret === 'string' ? parsed.appSecret : undefined,
      };
    } catch {
      throw new BadRequestException('Stored WhatsApp credentials could not be read.');
    }
  }

  /** BullMQ worker handler. Fails loudly when the provider is not configured. */
  async processSend(job: Job<WhatsAppJobData>): Promise<void> {
    const { tenantId, messageId } = job.data;
    const message = await this.prisma.whatsAppMessage.findFirst({ where: { id: messageId, tenantId } });
    if (!message) return;
    if (message.status === WhatsAppStatus.SENT || message.status === WhatsAppStatus.DELIVERED) return;

    const credentials = await this.tenantCredentials(tenantId);
    const token = credentials.token ?? this.config.get<string>('whatsapp.accessToken');
    const phoneNumberId = credentials.phoneNumberId ?? this.config.get<string>('whatsapp.phoneNumberId');
    if (!token || !phoneNumberId) {
      await this.prisma.whatsAppMessage.update({
        where: { id: messageId },
        data: { status: WhatsAppStatus.FAILED, error: 'WhatsApp Cloud API is not configured.' },
      });
      throw new Error('WhatsApp Cloud API is not configured.');
    }

    const version = this.config.get<string>('whatsapp.apiVersion') ?? 'v19.0';
    try {
      const response = await fetch(
        `https://graph.facebook.com/${version}/${phoneNumberId}/messages`,
        {
          method: 'POST',
          signal: AbortSignal.timeout(15_000),
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(this.buildGraphPayload(message)),
        },
      );
      const body = (await response.json()) as { messages?: { id: string }[]; error?: { message: string } };
      if (!response.ok) throw new Error(body.error?.message ?? `Graph API returned ${response.status}`);
      await this.prisma.whatsAppMessage.update({
        where: { id: messageId },
        data: {
          status: WhatsAppStatus.SENT,
          providerMessageId: body.messages?.[0]?.id,
          sentAt: new Date(),
          error: null,
        },
      });
    } catch (error) {
      const err = error as Error;
      await this.prisma.whatsAppMessage.update({
        where: { id: messageId },
        data: { status: WhatsAppStatus.FAILED, error: err.message.slice(0, 1000) },
      });
      throw err;
    }
  }

  /** Verifies Meta's X-Hub-Signature-256 header over the raw request body. */
  verifySignature(rawBody: Buffer | string, signature: string | undefined): void {
    const appSecret = this.config.get<string>('whatsapp.appSecret');
    if (!appSecret) throw new BadRequestException('Webhook signature verification is not configured.');
    const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
    if (!signature || !safeEqual(signature, expected)) {
      throw new BadRequestException('Invalid webhook signature.');
    }
  }

  /** Resolves a webhook to exactly one tenant without ever picking arbitrarily. */
  private async resolveWebhookTenant(body: Record<string, unknown>): Promise<string | undefined> {
    const entry = (body.entry as Record<string, unknown>[] | undefined)?.[0];
    if (!entry) return undefined;
    const phoneNumberId = String(
      (entry as { id?: string }).id ?? this.config.get<string>('whatsapp.phoneNumberId') ?? '',
    );
    const integrations = await this.prisma.integration.findMany({
      where: {
        provider: 'WHATSAPP_CLOUD',
        config: { path: ['phoneNumberId'], equals: phoneNumberId },
      },
      select: { tenantId: true },
    });
    if (integrations.length === 1) return integrations[0].tenantId;
    if (integrations.length === 0) {
      // Deterministic single-tenant fallback only: the configured phone number
      // must match and exactly one tenant may exist. Never pick arbitrarily.
      const configuredId = this.config.get<string>('whatsapp.phoneNumberId') ?? '';
      const tenantCount = await this.prisma.tenant.count();
      if (tenantCount === 1 && phoneNumberId && phoneNumberId === configuredId) {
        return (await this.prisma.tenant.findFirst({ select: { id: true } }))?.id;
      }
    }
    this.logger.warn(`Ignoring WhatsApp webhook for unresolvable phone number id: ${phoneNumberId}`);
    return undefined;
  }

  /** Verifies with the global secret or the resolved tenant's own app secret. */
  async verifyInboundSignature(rawBody: Buffer | string, signature: string | undefined, body: Record<string, unknown>): Promise<void> {
    const secrets = [this.config.get<string>('whatsapp.appSecret') ?? ''];
    const tenantId = await this.resolveWebhookTenant(body);
    if (tenantId) {
      try {
        const credentials = await this.tenantCredentials(tenantId);
        if (credentials.appSecret) secrets.push(credentials.appSecret);
      } catch {
        // Keep the global secret path available if stored credentials are unusable.
      }
    }
    if (!signature || !secrets.some((secret) => secret && safeEqual(signature, `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`))) {
      throw new BadRequestException('Invalid webhook signature.');
    }
  }

  /** Handles inbound messages and delivery receipts from Meta. Tenant is resolved by phone number id. */
  async handleWebhook(body: Record<string, unknown>): Promise<{ received: true }> {
    const entry = (body.entry as Record<string, unknown>[] | undefined)?.[0];
    if (!entry) return { received: true };
    const changes = (entry.changes as Record<string, unknown>[] | undefined) ?? [];
    const tenantId = await this.resolveWebhookTenant(body);
    if (!tenantId) return { received: true };

    for (const change of changes) {
      const value = (change.value ?? {}) as Record<string, unknown>;
      const statuses = (value.statuses as Record<string, unknown>[] | undefined) ?? [];
      for (const status of statuses) {
        const providerId = String(status.id ?? '');
        const mapped = STATUS_MAP[String(status.status)];
        if (providerId && mapped) {
          await this.prisma.whatsAppMessage.updateMany({
            where: { tenantId, providerMessageId: providerId },
            data: { status: mapped },
          });
        }
      }
      const messages = (value.messages as Record<string, unknown>[] | undefined) ?? [];
      const contacts = (value.contacts as Record<string, unknown>[] | undefined) ?? [];
      for (const message of messages) {
        const from = String(message.from ?? '');
        const text = ((message.text as Record<string, unknown> | undefined)?.body ?? '') as string;
        const stored = await this.prisma.whatsAppMessage.create({
          data: {
            tenantId,
            to: from,
            direction: WhatsAppDirection.INBOUND,
            content: { body: text, raw: message } as Prisma.InputJsonValue,
            providerMessageId: String(message.id ?? ''),
            status: WhatsAppStatus.DELIVERED,
            sentAt: new Date(),
          },
        });
        const customer = await this.prisma.customer.findFirst({
          where: { tenantId, phone: from },
          select: { id: true },
        });
        await this.prisma.activity.create({
          data: {
            tenantId,
            type: 'WHATSAPP',
            subject: 'Inbound WhatsApp message',
            body: text,
            occurredAt: new Date(),
            customerId: customer?.id,
            metadata: { messageId: stored.id, contactName: contacts[0]?.name } as Prisma.InputJsonValue,
          },
        });
      }
    }
    return { received: true };
  }

  /** Meta webhook verification handshake. */
  verifyWebhook(mode: string | undefined, token: string | undefined, challenge: string | undefined) {
    const expected = this.config.get<string>('whatsapp.verifyToken') ?? '';
    if (mode === 'subscribe' && token && expected && safeEqual(token, expected)) {
      return { challenge: challenge ?? '' };
    }
    throw new BadRequestException('Webhook verification failed.');
  }
}
