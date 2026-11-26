import { Test } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EventBusService } from '@/common/events/event-bus.service';
import { QueueService } from '@/queue/queue.service';
import { signPayload } from '@/common/utils/crypto.util';
import { WebhooksService } from './webhooks.service';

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
});
