import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '@/common/decorators/public.decorator';
import { PrismaService } from '@/prisma/prisma.service';
import { RedisService } from '@/redis/redis.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Liveness/readiness probe including DB and Redis checks' })
  async check() {
    const [database, cache] = await Promise.all([
      this.prisma.isHealthy(),
      this.redis.isHealthy(),
    ]);
    if (!database || !cache) {
      throw new ServiceUnavailableException(
        `CRM dependencies unavailable: database ${database ? 'up' : 'down'}, redis ${cache ? 'up' : 'down'}.`,
      );
    }
    return {
      status: 'ok',
      database: database ? 'up' : 'down',
      redis: cache ? 'up' : 'down',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    };
  }
}
