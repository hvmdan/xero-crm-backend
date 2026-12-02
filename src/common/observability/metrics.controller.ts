import { Controller, Get, Header, NotFoundException, Optional, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { Response } from 'express';
import { Public } from '@/common/decorators/public.decorator';
import { QueueService } from '@/queue/queue.service';
import { MetricsService } from './metrics.service';

/**
 * Prometheus scrape endpoint. Excluded from Swagger and intentionally mounted
 * at /api/v1/metrics; restrict it at the network / reverse-proxy layer so only
 * the monitoring system can reach it. Set METRICS_ENABLED=false to disable.
 */
@ApiExcludeController()
@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly config: ConfigService,
    @Optional() private readonly queue?: QueueService,
  ) {}

  @Public()
  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  async scrape(@Res() res: Response): Promise<void> {
    if (!this.config.get<boolean>('app.metricsEnabled')) {
      throw new NotFoundException();
    }
    await this.collectQueueMetrics();
    res.type('text/plain; version=0.0.4; charset=utf-8').send(this.metrics.render());
  }

  /** Publishes queue depth/failure gauges when a Redis-backed queue is wired up. */
  private async collectQueueMetrics(): Promise<void> {
    if (!this.queue) return;
    const stats = await this.queue.getQueueStats();
    for (const [queueName, states] of Object.entries(stats)) {
      for (const [state, count] of Object.entries(states)) {
        this.metrics.setGauge('crm_queue_jobs', 'Number of jobs by queue and state.', count, {
          queue: queueName,
          state,
        });
      }
    }
  }
}
