import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { WhatsAppStatusDto } from './whatsapp.dto';

describe('WhatsAppStatusDto', () => {
  it('accepts a status-only manual reconciliation payload', async () => {
    const dto = plainToInstance(WhatsAppStatusDto, { status: 'delivered' });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('still accepts the legacy providerMessageId field', async () => {
    const dto = plainToInstance(WhatsAppStatusDto, { status: 'read', providerMessageId: 'p1' });
    expect(await validate(dto)).toHaveLength(0);
  });
});
