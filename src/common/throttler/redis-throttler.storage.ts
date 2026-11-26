import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import { RedisService } from '@/redis/redis.service';

/** Shared rate-limit counters so multiple API instances enforce the same limits. */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);

  constructor(private readonly redis: RedisService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<{ totalHits: number; timeToExpire: number; isBlocked: boolean; timeToBlockExpire: number }> {
    const client = this.redis.getClient();
    if (client.status !== 'ready') {
      // Fail closed: a missing rate-limit store must not silently disable limits.
      throw new ServiceUnavailableException('Rate limit storage is unavailable.');
    }
    const storageKey = `throttle:${throttlerName}:${key}`;
    const blockKey = `${storageKey}:block`;
    const ttlSeconds = Math.max(1, Math.ceil(ttl / 1000));
    const results = await client
      .multi()
      .incr(storageKey)
      .expire(storageKey, ttlSeconds, 'NX')
      .pttl(storageKey)
      .exists(blockKey)
      .pttl(blockKey)
      .exec();

    const value = (index: number) => Number(results?.[index]?.[1] ?? 0);
    let totalHits = value(0);
    let timeToExpire = value(2);
    let isBlocked = value(3) === 1;
    let timeToBlockExpire = value(4);

    if (totalHits > limit && !isBlocked && blockDuration > 0) {
      await client.set(blockKey, '1', 'PX', blockDuration);
      isBlocked = true;
      timeToBlockExpire = blockDuration;
    }
    if (isBlocked && timeToBlockExpire < 0) {
      await client.del(blockKey);
      isBlocked = false;
      timeToBlockExpire = 0;
    }
    return { totalHits, timeToExpire, isBlocked, timeToBlockExpire };
  }
}
