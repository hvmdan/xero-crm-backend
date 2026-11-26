import { createHmac } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { QueueService } from '@/queue/queue.service';
import { encrypt } from '@/common/utils/crypto.util';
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
  const encryptionKey = '0'.repeat(64);
  const prisma = {
    whatsAppMessage: {
      findFirst: jest.fn().mockResolvedValue(message),
      update: jest.fn().mockResolvedValue(message),
    },
    integration: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn() },
    tenant: { count: jest.fn(), findFirst: jest.fn() },
  };
  const config = {
    get: jest.fn((key: string) => {
      const values: Record<string, string> = {
        'whatsapp.accessToken': 'test-token',
        'whatsapp.phoneNumberId': '123',
        'whatsapp.appSecret': 'global-app-secret',
        'auth.encryptionKey': encryptionKey,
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

  beforeEach(() => {
    prisma.integration.findFirst.mockResolvedValue(null);
    prisma.integration.findMany.mockResolvedValue([]);
    prisma.tenant.count.mockResolvedValue(0);
  });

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

  it('sends with the owning tenant credentials, not the global token', async () => {
    const credentials = encrypt(
      JSON.stringify({ accessToken: 'tenant-token', phoneNumberId: 'tenant-phone', appSecret: 'tenant-secret' }),
      encryptionKey,
    );
    prisma.integration.findFirst.mockResolvedValue({ credentials, config: { phoneNumberId: 'tenant-phone' } });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [{ id: 'provider-1' }] }),
    } as never);

    await service.processSend({ data: { tenantId: 't2', messageId: 'm1' } } as never);

    const [url, options] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('tenant-phone');
    expect((options.headers as Record<string, string>).Authorization).toBe('Bearer tenant-token');
  });

  it('never uses one tenant credentials for another tenant', async () => {
    const credentialsFor = (tenantId: string, token: string, phone: string) =>
      encrypt(JSON.stringify({ accessToken: token, phoneNumberId: phone }), encryptionKey);
    prisma.integration.findFirst.mockImplementation(({ where }) =>
      Promise.resolve({
        credentials:
          where.tenantId === 't1'
            ? credentialsFor('t1', 'token-tenant-1', 'phone-1')
            : credentialsFor('t2', 'token-tenant-2', 'phone-2'),
        config: {},
      }),
    );
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [{ id: 'provider-1' }] }),
    } as never);

    await service.processSend({ data: { tenantId: 't1', messageId: 'm1' } } as never);
    await service.processSend({ data: { tenantId: 't2', messageId: 'm1' } } as never);

    const calls = fetchSpy.mock.calls as [string, RequestInit][];
    expect((calls[0][1].headers as Record<string, string>).Authorization).toBe('Bearer token-tenant-1');
    expect((calls[1][1].headers as Record<string, string>).Authorization).toBe('Bearer token-tenant-2');
    expect(calls[0][0]).toContain('phone-1');
    expect(calls[1][0]).toContain('phone-2');
  });

  it('accepts a webhook signed with the resolved tenant app secret', async () => {
    const credentials = encrypt(JSON.stringify({ appSecret: 'tenant-secret' }), encryptionKey);
    prisma.integration.findMany.mockResolvedValue([{ tenantId: 't2' }]);
    prisma.integration.findFirst.mockResolvedValue({ credentials, config: {} });
    const body = { entry: [{ id: 'tenant-phone', changes: [] }] };
    const raw = JSON.stringify(body);
    const signature = `sha256=${createHmac('sha256', 'tenant-secret').update(raw).digest('hex')}`;

    await expect(service.verifyInboundSignature(raw, signature, body)).resolves.toBeUndefined();
  });

  it('rejects a webhook signed with another tenant secret or the wrong global secret', async () => {
    prisma.integration.findMany.mockResolvedValue([{ tenantId: 't2' }]);
    prisma.integration.findFirst.mockResolvedValue(null);
    const body = { entry: [{ id: 'tenant-phone', changes: [] }] };
    const raw = JSON.stringify(body);
    const attacker = `sha256=${createHmac('sha256', 'attacker-secret').update(raw).digest('hex')}`;

    await expect(service.verifyInboundSignature(raw, attacker, body)).rejects.toThrow(/Invalid webhook signature/);
  });
});
