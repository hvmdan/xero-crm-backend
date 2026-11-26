import { Test } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { EmailStatus } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/prisma/prisma.service';
import { QueueService } from '@/queue/queue.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EmailService } from './email.service';

describe('EmailService tenant-scoped delivery callbacks', () => {
  let service: EmailService;
  const prisma = {
    emailMessage: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
    emailTemplate: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
    customer: { findFirst: jest.fn() },
  };
  const queue = { add: jest.fn() };
  const config = { get: jest.fn().mockReturnValue(undefined) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        EmailService,
        { provide: PrismaService, useValue: prisma },
        { provide: QueueService, useValue: queue },
        { provide: ConfigService, useValue: config },
        { provide: AuditService, useValue: audit },
      ],
    }).compile();
    service = module.get(EmailService);
  });

  it('scopes status updates to the tenant that owns the message', async () => {
    await service.handleDeliveryStatus('t1', 'provider-1', EmailStatus.DELIVERED);
    expect(prisma.emailMessage.updateMany).toHaveBeenCalledWith({
      where: { tenantId: 't1', providerMessageId: 'provider-1' },
      data: { status: EmailStatus.DELIVERED },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 't1', entityType: 'EmailMessage' }),
    );
  });

  it('fails loudly when the message does not belong to the tenant', async () => {
    prisma.emailMessage.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.handleDeliveryStatus('t2', 'provider-1', EmailStatus.DELIVERED),
    ).rejects.toThrow(NotFoundException);
  });

  it('stores the owning customer on the message for the customer timeline', async () => {
    prisma.customer.findFirst.mockResolvedValueOnce({ id: 'c1' });
    prisma.emailMessage.create.mockResolvedValueOnce({ id: 'm1', status: EmailStatus.QUEUED });

    await service.enqueue('t1', {
      to: 'client@example.invalid',
      subject: 'Follow-up',
      customerId: 'c1',
    });

    expect(prisma.customer.findFirst).toHaveBeenCalledWith({ where: { id: 'c1', tenantId: 't1' } });
    expect(prisma.emailMessage.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        metadata: expect.objectContaining({ customerId: 'c1' }),
      }),
    });
  });

  it('rejects a customer from another tenant', async () => {
    prisma.customer.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.enqueue('t1', { to: 'client@example.invalid', subject: 'Follow-up', customerId: 'foreign' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('bounds SMTP socket waits so a provider stall cannot hold a worker indefinitely', () => {
    config.get.mockImplementation((key: string) => {
      const values: Record<string, unknown> = {
        'mail.driver': 'smtp',
        'app.env': 'development',
        'mail.host': 'smtp.example.invalid',
        'mail.port': 587,
        'mail.secure': false,
      };
      return values[key];
    });
    const transporter = (service as unknown as { getTransporter: () => { options: Record<string, unknown> } }).getTransporter();
    expect(transporter.options).toEqual(
      expect.objectContaining({
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 30_000,
      }),
    );
  });
});
