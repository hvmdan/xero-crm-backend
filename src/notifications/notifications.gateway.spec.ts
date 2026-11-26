import * as jwt from 'jsonwebtoken';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/prisma/prisma.service';
import { NotificationsGateway } from './notifications.gateway';

jest.mock('jsonwebtoken', () => ({ verify: jest.fn() }));

describe('NotificationsGateway', () => {
  const config = {
    get: jest.fn((key: string) => {
      if (key === 'app.frontendUrl') return 'http://localhost:5173';
      if (key === 'auth.accessSecret') return 'test-secret';
      return undefined;
    }),
  };
  const prisma = {
    user: { findFirst: jest.fn() },
  };
  let gateway: NotificationsGateway;

  const socket = () => ({
    handshake: { auth: { token: 'access-token' }, headers: {} },
    data: {} as Record<string, unknown>,
    join: jest.fn(),
    disconnect: jest.fn(),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    gateway = new NotificationsGateway(
      config as unknown as ConfigService,
      prisma as unknown as PrismaService,
    );
  });

  afterEach(() => gateway.onApplicationShutdown());

  it('emits private notifications only to the tenant-scoped user room', () => {
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    gateway.server = { to, fetchSockets: jest.fn() } as never;

    gateway.sendToUser('t1', 'u1', 'notification', { id: 'n1' });

    expect(to).toHaveBeenCalledTimes(1);
    expect(to).toHaveBeenCalledWith('tenant:t1:user:u1');
    expect(emit).toHaveBeenCalledWith('notification', { id: 'n1' });
  });

  it('joins the tenant room and a tenant-scoped user room after validation', async () => {
    (jwt.verify as jest.Mock).mockReturnValue({
      sub: 'u1',
      tid: 't1',
      type: 'access',
      jti: 's1',
    });
    prisma.user.findFirst.mockResolvedValue({ id: 'u1' });
    const client = socket();

    await gateway.handleConnection(client as never);

    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'u1',
          tenantId: 't1',
          tenant: { status: { in: ['TRIAL', 'ACTIVE'] } },
        }),
      }),
    );
    expect(client.join).toHaveBeenCalledWith('tenant:t1');
    expect(client.join).toHaveBeenCalledWith('tenant:t1:user:u1');
    expect(client.disconnect).not.toHaveBeenCalled();
  });

  it('disconnects a token whose tenant or session is no longer active', async () => {
    (jwt.verify as jest.Mock).mockReturnValue({
      sub: 'u1',
      tid: 't1',
      type: 'access',
      jti: 's1',
    });
    prisma.user.findFirst.mockResolvedValue(null);
    const client = socket();

    await gateway.handleConnection(client as never);

    expect(client.join).not.toHaveBeenCalled();
    expect(client.disconnect).toHaveBeenCalledWith(true);
  });
});
