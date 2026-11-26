import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { FieldValueDto, SetValuesDto } from './custom-fields.dto';

describe('Custom field value DTOs', () => {
  it('keeps a scalar value through whitelist validation', async () => {
    const dto = plainToInstance(FieldValueDto, { fieldId: 'field-1', value: 'hello' });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('keeps an object value through whitelist validation', async () => {
    const dto = plainToInstance(FieldValueDto, { fieldId: 'field-1', value: { nested: true } });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('rejects a value entry without a value', async () => {
    const dto = plainToInstance(FieldValueDto, { fieldId: 'field-1' });
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });

  it('accepts a complete set-values payload', async () => {
    const dto = plainToInstance(SetValuesDto, {
      entity: 'CUSTOMER',
      entityId: 'customer-1',
      values: [{ fieldId: 'field-1', value: 42 }],
    });
    expect(await validate(dto)).toHaveLength(0);
  });
});
