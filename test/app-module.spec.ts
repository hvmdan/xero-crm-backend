import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';
import { QueueService } from '../src/queue/queue.service';
import { AuthService } from '../src/auth/auth.service';
import { WorkflowsService } from '../src/workflows/workflows.service';
import { WebhooksService } from '../src/webhooks/webhooks.service';

/**
 * Verifies that the entire dependency-injection graph can be constructed
 * without external services. This catches circular dependencies and missing
 * providers without requiring PostgreSQL or Redis.
 */
describe('AppModule dependency graph', () => {
  it('boots all modules with mocked infrastructure', async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(RedisService)
      .useValue({})
      .overrideProvider(QueueService)
      .useValue({ add: jest.fn(), addDelayed: jest.fn(), getConnection: jest.fn() })
      .compile();

    const app = module.createNestApplication();
    await app.init();

    expect(app.get(AuthService)).toBeDefined();
    expect(app.get(WorkflowsService)).toBeDefined();
    expect(app.get(WebhooksService)).toBeDefined();

    await app.close();
  });
});
