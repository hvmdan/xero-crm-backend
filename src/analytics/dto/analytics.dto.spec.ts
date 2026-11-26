import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AnalyticsQueryDto } from './analytics.dto';

describe('AnalyticsQueryDto', () => {
  it('accepts ISO 8601 date strings from the query string', async () => {
    const dto = plainToInstance(AnalyticsQueryDto, {
      from: new Date('2026-01-01T00:00:00.000Z').toISOString(),
      to: new Date('2026-01-31T23:59:59.999Z').toISOString(),
      teamId: 'team-1',
    });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('rejects malformed dates', async () => {
    const dto = plainToInstance(AnalyticsQueryDto, { from: 'yesterday' });
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });
});
