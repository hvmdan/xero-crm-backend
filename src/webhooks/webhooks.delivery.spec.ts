import { Test } from '@nestjs/testing';
import { DeliveryStatus } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EventBusService } from '@/common/events/event-bus.service';
import { QueueService } from '@/queue/queue.service';
import { WebhooksService } from './webhooks.service';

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
      ],
    }).compile();
    service = module.get(WebhooksService);
  });

  it('does not deliver to an inactive subscription', async () => {
    prisma.webhook.findFirst.mockResolvedValue({ id: 'w1', status: 'INACTIVE' });
    const fetchSpy = jest.spyOn(global, 'fetch');
    await service.processDelivery({ data: { tenantId: 't1', deliveryId: 'd1' } } as never);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(prisma.webhookDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: DeliveryStatus.FAILED,
          error: expect.stringMatching(/inactive/i),
        }),
      }),
    );
    fetchSpy.mockRestore();
  });

  it('ignores stale jobs for deliveries that already failed or succeeded', async () => {
    prisma.webhookDelivery.findFirst.mockResolvedValue({
      ...delivery,
      status: DeliveryStatus.FAILED,
    });
    const fetchSpy = jest.spyOn(global, 'fetch');
    await service.processDelivery({ data: { tenantId: 't1', deliveryId: 'd1' } } as never);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(prisma.webhookDelivery.update).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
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
});
