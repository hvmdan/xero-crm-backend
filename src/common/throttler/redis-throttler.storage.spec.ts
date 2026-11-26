import { ServiceUnavailableException } from '@nestjs/common';
import { RedisThrottlerStorage } from './redis-throttler.storage';

describe('RedisThrottlerStorage', () => {
  const buildClient = (hits: number, blocked = 0) => {
    const multi = {
      incr: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      pttl: jest.fn().mockReturnThis(),
      exists: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        [null, hits],
        [null, 1],
        [null, 60_000],
        [null, blocked],
        [null, -1],
      ]),
    };
    return {
      status: 'ready',
      multi: jest.fn(() => multi),
      set: jest.fn().mockResolvedValue('OK'),
      del: jest.fn().mockResolvedValue(1),
    };
  };
  const storage = (client: unknown) =>
    new RedisThrottlerStorage({ getClient: () => client } as never);

  it('shares counters under a deterministic key', async () => {
    const client = buildClient(2);
    const result = await storage(client).increment('203.0.113.9', 60_000, 100, 0, 'default');
    expect(client.multi().incr).toHaveBeenCalledWith('throttle:default:203.0.113.9');
    expect(result).toMatchObject({ totalHits: 2, timeToExpire: 60_000, isBlocked: false });
  });

  it('blocks a client that exceeds the shared limit', async () => {
    const client = buildClient(6);
    const result = await storage(client).increment('203.0.113.9', 60_000, 5, 30_000, 'default');
    expect(client.set).toHaveBeenCalledWith('throttle:default:203.0.113.9:block', '1', 'PX', 30_000);
    expect(result.isBlocked).toBe(true);
  });

  it('fails closed when Redis is unavailable', async () => {
    const client = { ...buildClient(1), status: 'end' };
    await expect(storage(client).increment('ip', 1000, 5, 0, 'default')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
