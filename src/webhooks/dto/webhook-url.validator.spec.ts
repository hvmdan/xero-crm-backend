import { validate } from 'class-validator';
import { CreateWebhookDto } from './webhooks.dto';

describe('CreateWebhookDto.url SSRF validation', () => {
  const original = process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS;

  beforeEach(() => {
    delete process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS;
  });

  afterEach(() => {
    if (original === undefined) delete process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS;
    else process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS = original;
  });

  const dto = (url: string) => {
    const value = new CreateWebhookDto();
    Object.assign(value, { name: 'Hook', url, events: ['lead.created'] });
    return value;
  };

  it.each([
    'http://127.0.0.1:9876/hook',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]/hook',
    'http://10.0.0.5/hook',
    'http://192.168.1.5/hook',
    'http://0.0.0.0/hook',
  ])('rejects internal destination %s', async (url) => {
    const errors = await validate(dto(url));
    expect(errors.some((error) => error.property === 'url')).toBe(true);
  });

  it('allows loopback only with the explicit local override', async () => {
    process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS = 'true';
    const errors = await validate(dto('http://127.0.0.1:9876/hook'));
    expect(errors).toHaveLength(0);
  });

  it('rejects credentials and non-http URLs', async () => {
    expect(await validate(dto('http://user:pass@8.8.8.8/hook'))).toHaveLength(1);
    expect(await validate(dto('file:///etc/passwd'))).toHaveLength(1);
  });
});
