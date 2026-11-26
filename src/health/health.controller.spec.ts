import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';

describe('HealthController readiness', () => {
  const controller = (database: boolean, redis: boolean) =>
    new HealthController(
      { isHealthy: jest.fn().mockResolvedValue(database) } as never,
      { isHealthy: jest.fn().mockResolvedValue(redis) } as never,
    );

  it('reports process liveness without checking dependencies', () => {
    expect(controller(false, false).live().status).toBe('alive');
  });

  it('returns ok only when both dependencies are up', async () => {
    const result = await controller(true, true).check();
    expect(result.status).toBe('ok');
    expect(result.database).toBe('up');
    expect(result.redis).toBe('up');
  });

  it('returns 503 when the database is down', async () => {
    await expect(controller(false, true).check()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('returns 503 when Redis is down', async () => {
    await expect(controller(true, false).check()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
