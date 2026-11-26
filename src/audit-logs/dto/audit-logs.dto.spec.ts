import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuditQueryDto } from './audit-logs.dto';

describe('AuditQueryDto', () => {
  it('accepts pagination and action filters', async () => {
    const dto = plainToInstance(AuditQueryDto, { limit: '5', page: '1', action: 'CREATE', entityType: 'Customer' });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.limit).toBe(5);
  });

  it('rejects an unknown action', async () => {
    const dto = plainToInstance(AuditQueryDto, { action: 'NOPE' });
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });
});
