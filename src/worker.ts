import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Job, Worker } from 'bullmq';
import { AppModule } from './app.module';
import { validateEnvironment } from './config/env.validation';
import { isJsonLogging } from './config/configuration';
import { registerShutdownSignals } from './common/utils/shutdown';
import { JsonLoggerService } from './common/observability/json-logger.service';
import { QueueService } from './queue/queue.service';
import { JOBS, QUEUES } from './queue/queue.constants';
import { EmailService } from './email/email.service';
import { TasksService } from './tasks/tasks.service';
import { WorkflowsService } from './workflows/workflows.service';
import { WebhooksService } from './webhooks/webhooks.service';
import { WhatsAppService } from './whatsapp/whatsapp.service';
import { ReportsService } from './reports/reports.service';

async function bootstrapWorker(): Promise<void> {
  validateEnvironment();
  const logger = new Logger('Worker');
  const jsonLogs = isJsonLogging();
  const app = await NestFactory.createApplicationContext(AppModule, {
    bufferLogs: jsonLogs,
    logger: jsonLogs ? false : ['error', 'warn', 'log'],
  });
  if (jsonLogs) {
    app.useLogger(new JsonLoggerService());
  }
  const config = app.get(ConfigService);
  const queueService = app.get(QueueService);
  const connection = queueService.getConnection();
  const concurrency = config.get<number>('worker.concurrency') ?? 10;

  const email = app.get(EmailService);
  const tasks = app.get(TasksService);
  const workflows = app.get(WorkflowsService);
  const webhooks = app.get(WebhooksService);
  const whatsapp = app.get(WhatsAppService);
  const reports = app.get(ReportsService);

  const processors = {
    [QUEUES.EMAIL]: (job: Job) => email.processSendEmail(job as never),
    [QUEUES.REMINDERS]: (job: Job) => tasks.processReminder(job as never),
    [QUEUES.WORKFLOWS]: (job: Job) =>
      job.name === JOBS.RUN_SCHEDULED_WORKFLOW
        ? workflows.processScheduled(job as never)
        : workflows.processExecution(job as never),
    [QUEUES.WEBHOOKS]: (job: Job) => webhooks.processDelivery(job as never),
    [QUEUES.WHATSAPP]: (job: Job) => whatsapp.processSend(job as never),
    [QUEUES.REPORTS]: (job: Job) => reports.processReport(job as never),
  };

  const workers = Object.entries(processors).map(
    ([name, processor]) =>
      new Worker(name, processor as (job: Job) => Promise<void>, { connection, concurrency }),
  );

  for (const worker of workers) {
    worker.on('failed', (job, error) => {
      logger.error(`${worker.name} job ${job?.id} failed: ${error.message}`);
    });
    worker.on('error', (error) => logger.error(`${worker.name} error: ${error.message}`));
  }

  logger.log(`Worker started with ${workers.length} queues (concurrency ${concurrency}).`);

  registerShutdownSignals(async () => {
    logger.log('Shutting down workers...');
    await Promise.all(workers.map((worker) => worker.close()));
    await app.close();
  });
}

void bootstrapWorker();
