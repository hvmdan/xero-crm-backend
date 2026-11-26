import configuration from './configuration';

describe('configuration', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it('does not expose development secret fallbacks for mixed-case production values', () => {
    process.env.NODE_ENV = 'Production';
    delete process.env.JWT_ACCESS_SECRET;
    delete process.env.JWT_REFRESH_SECRET;
    delete process.env.WEBHOOK_SIGNING_SECRET;
    const config = configuration();
    expect(config.auth.accessSecret).toBeUndefined();
    expect(config.auth.refreshSecret).toBeUndefined();
    expect(config.auth.webhookSecret).toBeUndefined();
  });

  it('parses numeric settings from the environment', () => {
    process.env.PORT = '4123';
    process.env.REDIS_DB = '2';
    const config = configuration();
    expect(config.app.port).toBe(4123);
    expect(config.redis.db).toBe(2);
  });
});
