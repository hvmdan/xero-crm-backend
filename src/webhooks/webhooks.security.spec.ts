import { Test } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EventBusService } from '@/common/events/event-bus.service';
import { QueueService } from '@/queue/queue.service';
import { RedisService } from '@/redis/redis.service';
import { signPayload } from '@/common/utils/crypto.util';
import { WebhooksService } from './webhooks.service';
import { sealWebhookSecret } from './webhook-secret';

describe('WebhooksService inbound authentication', () => {
  let service: WebhooksService;
  const storedSecret = 'a-very-long-server-side-signing-secret';
  const prisma = {
    webhook: { findFirst: jest.fn(), findMany: jest.fn() },
    workflow: { findMany: jest.fn() },
    workflowExecution: { create: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const events = { emit: jest.fn(), onAny: jest.fn() };
  const queue = { add: jest.fn().mockResolvedValue('job1') };
  const config = { get: jest.fn().mockReturnValue('0'.repeat(64)) };
  const redisSet = jest.fn().mockResolvedValue('OK');
  const redis = { getClient: () => ({ set: redisSet }) };

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.webhook.findFirst.mockResolvedValue({ id: 'w1', secret: storedSecret });
    prisma.webhook.findMany.mockResolvedValue([{ id: 'w1', secret: storedSecret }]);
    prisma.workflow.findMany.mockResolvedValue([{ id: 'wf1' }]);
    prisma.workflowExecution.create.mockResolvedValue({ id: 'exec1' });
    const module = await Test.createTestingModule({
      providers: [
        WebhooksService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: audit },
        { provide: EventBusService, useValue: events },
        { provide: QueueService, useValue: queue },
        { provide: ConfigService, useValue: config },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();
    service = module.get(WebhooksService);
  });

  it('rejects when the tenant has no active subscription for the event', async () => {
    prisma.webhook.findMany.mockResolvedValueOnce([]);
    await expect(service.receiveInbound('t1', 'sig', '{}', 'lead.created', {})).rejects.toThrow(
      NotFoundException,
    );
  });

  it('rejects a signature made with a caller-supplied secret', async () => {
    const body = '{"hello":"world"}';
    const attackerSignature = signPayload(body, 'attacker-controlled-secret');
    await expect(
      service.receiveInbound('t1', attackerSignature, body, 'lead.created', { hello: 'world' }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.workflowExecution.create).not.toHaveBeenCalled();
  });

  it('accepts a signature from any active subscription for the same event', async () => {
    const secondSecret = 'a-different-subscription-signing-secret';
    prisma.webhook.findMany.mockResolvedValue([
      { id: 'w1', secret: 'first-secret-that-does-not-match-the-signature' },
      { id: 'w2', secret: secondSecret },
    ]);
    const body = '{"hello":"world"}';
    const signature = signPayload(body, secondSecret);
    await expect(
      service.receiveInbound('t1', signature, body, 'lead.created', { hello: 'world' }),
    ).resolves.toMatchObject({ received: true });
  });

  it('accepts a signature when the stored secret is sealed at rest', async () => {
    const body = '{"hello":"sealed"}';
    prisma.webhook.findMany.mockResolvedValueOnce([
      { id: 'w1', secret: sealWebhookSecret(storedSecret, '0'.repeat(64)) },
    ]);
    const signature = signPayload(body, storedSecret);
    await expect(
      service.receiveInbound('t1', signature, body, 'lead.created', { hello: 'sealed' }),
    ).resolves.toMatchObject({ received: true });
  });

  it('accepts a valid signature using the tenant stored secret and processes the event', async () => {
    const body = '{"hello":"world"}';
    const signature = signPayload(body, storedSecret);
    const result = await service.receiveInbound('t1', signature, body, 'lead.created', {
      hello: 'world',
    });
    expect(result).toMatchObject({ received: true, event: 'lead.created', workflowsTriggered: 1 });
    expect(prisma.workflowExecution.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId: 't1', workflowId: 'wf1', status: 'RUNNING' }),
      }),
    );
    expect(events.emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'webhook.inbound.lead.created', tenantId: 't1' }),
    );
  });

  it('rejects a stale replay-protection timestamp', async () => {
    await expect(
      service.receiveInbound('t1', 'sig', '{}', 'lead.created', {}, {
        id: 'e1',
        timestamp: String(Date.now() - 600_000),
      }),
    ).rejects.toThrow(/timestamp/i);
  });

  it('requires both replay headers when either is present', async () => {
    await expect(
      service.receiveInbound('t1', 'sig', '{}', 'lead.created', {}, { id: 'e1' }),
    ).rejects.toThrow(/Both replay headers/);
  });

  it('accepts a signed replay-protected event exactly once', async () => {
    const body = '{"hello":"replay"}';
    const timestamp = String(Date.now());
    const signature = signPayload(`${timestamp}.e1.${body}`, storedSecret);
    const first = await service.receiveInbound('t1', signature, body, 'lead.created', {}, {
      id: 'e1',
      timestamp,
    });
    expect(first).toMatchObject({ received: true, workflowsTriggered: 1 });
    expect(redisSet).toHaveBeenCalledWith(
      'webhook:inbound:t1:lead.created:e1',
      '1',
      'EX',
      300,
      'NX',
    );

    redisSet.mockResolvedValueOnce(null);
    const duplicate = await service.receiveInbound('t1', signature, body, 'lead.created', {}, {
      id: 'e1',
      timestamp,
    });
    expect(duplicate).toMatchObject({ received: true, duplicate: true, workflowsTriggered: 0 });
    expect(events.emit).toHaveBeenCalledTimes(1);
  });
});
