import { Injectable, Logger, OnApplicationShutdown, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, JobsOptions } from 'bullmq';
import IORedis from 'ioredis';
import {
  DEFAULT_JOB_OPTIONS,
  QueueName,
  QUEUES,
} from './queue.constants';

@Injectable()
export class QueueService implements OnApplicationShutdown {
  private readonly logger = new Logger(QueueService.name);
  private readonly connection: IORedis;
  private readonly queues: Map<QueueName, Queue> = new Map();

  constructor(private readonly config: ConfigService) {
    this.connection = new IORedis({
      host: this.config.get<string>('redis.host'),
      port: this.config.get<number>('redis.port'),
      password: this.config.get<string>('redis.password'),
      db: this.config.get<number>('redis.db'),
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
    this.connection.on('error', (error: Error) =>
      this.logger.warn(`Redis connection error: ${error.message}`),
    );

    for (const name of Object.values(QUEUES)) {
      this.queues.set(
        name,
        new Queue(name, {
          connection: this.connection,
          defaultJobOptions: DEFAULT_JOB_OPTIONS,
        }),
      );
    }
  }

  getQueue(name: QueueName): Queue {
    const queue = this.queues.get(name);
    if (!queue) throw new Error(`Unknown queue: ${name}`);
    return queue;
  }

  getConnection(): IORedis {
    return this.connection;
  }

  private assertReady(): void {
    if (this.connection.status !== 'ready') {
      throw new ServiceUnavailableException('Redis queue is unavailable.');
    }
  }

  async add<T>(
    queueName: QueueName,
    jobName: string,
    data: T,
    options: JobsOptions = {},
  ): Promise<string> {
    this.assertReady();
    const job = await this.getQueue(queueName).add(jobName, data as object, {
      ...DEFAULT_JOB_OPTIONS,
      ...options,
    });
    return job.id ?? '';
  }

  /** Schedules a one-off delayed job. */
  async addDelayed<T>(
    queueName: QueueName,
    jobName: string,
    data: T,
    delayMs: number,
    options: JobsOptions = {},
  ): Promise<string> {
    return this.add(queueName, jobName, data, { ...options, delay: Math.max(0, delayMs) });
  }

  async removeJob(queueName: QueueName, jobId: string): Promise<void> {
    this.assertReady();
    const job = await this.getQueue(queueName).getJob(jobId);
    await job?.remove();
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all([...this.queues.values()].map((queue) => queue.close()));
    await this.connection.quit().catch(() => undefined);
  }
}
