import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DeliveryStatus } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EventBusService } from '@/common/events/event-bus.service';
import { QueueService } from '@/queue/queue.service';
import { RedisService } from '@/redis/redis.service';
import { postWebhook } from '@/common/utils/network';
import { signPayload } from '@/common/utils/crypto.util';
import { WebhooksService } from './webhooks.service';
import { sealWebhookSecret } from './webhook-secret';

jest.mock('@/common/utils/network', () => ({ postWebhook: jest.fn() }));

describe('WebhooksService delivery reliability', () => {
  let service: WebhooksService;
  const prisma = {
    webhook: { findFirst: jest.fn(), findMany: jest.fn() },
    webhookDelivery: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const events = { emit: jest.fn(), onAny: jest.fn() };
  const queue = { add: jest.fn() };
  const config = { get: jest.fn().mockReturnValue('0'.repeat(64)) };
  const delivery = {
    id: 'd1',
    tenantId: 't1',
    webhookId: 'w1',
    event: 'lead.created',
    payload: { id: 'l1' },
    status: DeliveryStatus.PENDING,
    attempts: 0,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    (postWebhook as jest.Mock).mockResolvedValue({ status: 200, body: 'ok' });
    prisma.webhookDelivery.findFirst.mockResolvedValue({ ...delivery });
    prisma.webhookDelivery.update.mockResolvedValue({});
    prisma.webhook.findFirst.mockResolvedValue({
      id: 'w1',
      tenantId: 't1',
      status: 'ACTIVE',
      secret: 'secret',
    });
    const module = await Test.createTestingModule({
      providers: [
        WebhooksService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: audit },
        { provide: EventBusService, useValue: events },
        { provide: QueueService, useValue: queue },
        { provide: ConfigService, useValue: config },
        { provide: RedisService, useValue: { getClient: () => ({ set: jest.fn() }) } },
      ],
    }).compile();
    service = module.get(WebhooksService);
  });

  it('does not deliver to an inactive subscription', async () => {
    prisma.webhook.findFirst.mockResolvedValue({ id: 'w1', status: 'INACTIVE' });
    await service.processDelivery({ data: { tenantId: 't1', deliveryId: 'd1' } } as never);
    expect(postWebhook).not.toHaveBeenCalled();
    expect(prisma.webhookDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: DeliveryStatus.FAILED,
          error: expect.stringMatching(/inactive/i),
        }),
      }),
    );
  });

  it('ignores stale jobs for deliveries that already failed or succeeded', async () => {
    prisma.webhookDelivery.findFirst.mockResolvedValue({
      ...delivery,
      status: DeliveryStatus.FAILED,
    });
    await service.processDelivery({ data: { tenantId: 't1', deliveryId: 'd1' } } as never);
    expect(postWebhook).not.toHaveBeenCalled();
    expect(prisma.webhookDelivery.update).not.toHaveBeenCalled();
  });

  it('resets the attempt budget on a manual retry', async () => {
    await service.retryDelivery('t1', 'u1', 'd1');
    expect(prisma.webhookDelivery.update).toHaveBeenCalledWith({
      where: { id: 'd1' },
      data: expect.objectContaining({ attempts: 0, status: DeliveryStatus.PENDING }),
    });
    expect(queue.add).toHaveBeenCalled();
  });

  it('marks a delivery failed when it cannot be enqueued', async () => {
    prisma.webhook.findMany.mockResolvedValue([{ id: 'w1' }]);
    prisma.webhookDelivery.create.mockResolvedValue({ id: 'd2' });
    queue.add.mockRejectedValue(new Error('redis unavailable'));

    await service.dispatch('t1', 'lead.created', { id: 'l1' });

    expect(prisma.webhookDelivery.update).toHaveBeenCalledWith({
      where: { id: 'd2' },
      data: expect.objectContaining({
        status: DeliveryStatus.FAILED,
        error: expect.stringMatching(/redis unavailable/i),
      }),
    });
  });

  it('does not leave a manually retried delivery pending when enqueue fails', async () => {
    queue.add.mockRejectedValueOnce(new Error('redis unavailable'));

    await expect(service.retryDelivery('t1', 'u1', 'd1')).rejects.toThrow(/redis unavailable/);

    expect(prisma.webhookDelivery.update).toHaveBeenCalledWith({
      where: { id: 'd1' },
      data: expect.objectContaining({
        status: DeliveryStatus.FAILED,
        error: expect.stringMatching(/Retry enqueue failed.*redis unavailable/i),
        nextRetryAt: null,
      }),
    });
  });

  it('signs outbound payloads with the decrypted secret', async () => {
    const plaintext = 'a-real-signing-secret';
    prisma.webhook.findFirst.mockResolvedValue({
      id: 'w1',
      tenantId: 't1',
      status: 'ACTIVE',
      secret: sealWebhookSecret(plaintext, '0'.repeat(64)),
      url: 'https://8.8.8.8/hook',
    });
    await service.processDelivery({ data: { tenantId: 't1', deliveryId: 'd1' } } as never);

    const rawBody = JSON.stringify({
      id: delivery.id,
      event: delivery.event,
      createdAt: delivery.createdAt.toISOString(),
      data: delivery.payload,
    });
    const options = (postWebhook as jest.Mock).mock.calls[0][1] as {
      headers: Record<string, string>;
    };
    expect(options.headers['X-CRM-Signature']).toBe(signPayload(rawBody, plaintext));
  });

  it('treats a redirect response as a failed delivery instead of following it', async () => {
    (postWebhook as jest.Mock).mockResolvedValueOnce({ status: 302, body: '' });
    await expect(
      service.processDelivery({ data: { tenantId: 't1', deliveryId: 'd1' } } as never),
    ).rejects.toThrow(/302/);
    expect(prisma.webhookDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: DeliveryStatus.RETRYING }),
      }),
    );
  });
});
