import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { QueueService } from '@/queue/queue.service';
import { WhatsAppService } from './whatsapp.service';

describe('WhatsAppService outbound reliability', () => {
  const message = {
    id: 'm1',
    tenantId: 't1',
    to: '+15550101000',
    templateName: null,
    content: { body: 'hello' },
    status: 'QUEUED',
  };
  const prisma = {
    whatsAppMessage: {
      findFirst: jest.fn().mockResolvedValue(message),
      update: jest.fn().mockResolvedValue(message),
    },
  };
  const config = {
    get: jest.fn((key: string) => {
      const values: Record<string, string> = {
        'whatsapp.accessToken': 'test-token',
        'whatsapp.phoneNumberId': '123',
      };
      return values[key];
    }),
  };
  const queue = { add: jest.fn() };
  const audit = { record: jest.fn() };
  const service = new WhatsAppService(
    prisma as never,
    config as unknown as ConfigService,
    queue as never,
    audit as never,
  );

  afterEach(() => jest.restoreAllMocks());

  it('adds an abort timeout to Graph API requests', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [{ id: 'provider-1' }] }),
    } as never);

    await service.processSend({ data: { tenantId: 't1', messageId: 'm1' } } as never);

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('graph.facebook.com'),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
});
