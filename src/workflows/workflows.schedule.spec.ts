import { Test } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { WorkflowStatus, WorkflowTrigger } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EventBusService } from '@/common/events/event-bus.service';
import { QueueService } from '@/queue/queue.service';
import { JOBS, QUEUES } from '@/queue/queue.constants';
import { LeadsService } from '@/leads/leads.service';
import { TasksService } from '@/tasks/tasks.service';
import { NotificationsService } from '@/notifications/notifications.service';
import { EmailService } from '@/email/email.service';
import { WorkflowsService } from './workflows.service';

describe('WorkflowsService scheduled execution', () => {
  let service: WorkflowsService;
  const prisma = {
    workflow: {
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    workflowExecution: { create: jest.fn().mockResolvedValue({ id: 'exec1' }), findFirst: jest.fn() },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const events = { onAny: jest.fn(), emit: jest.fn() };
  const queue = { add: jest.fn().mockResolvedValue('job1'), removeJob: jest.fn().mockResolvedValue(undefined) };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        WorkflowsService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuditService, useValue: audit },
        { provide: EventBusService, useValue: events },
        { provide: QueueService, useValue: queue },
        { provide: LeadsService, useValue: {} },
        { provide: TasksService, useValue: {} },
        { provide: NotificationsService, useValue: {} },
        { provide: EmailService, useValue: {} },
      ],
    }).compile();
    service = module.get(WorkflowsService);
  });

  it('requires a valid schedule configuration', async () => {
    prisma.workflow.create.mockResolvedValue({
      id: 'wf1',
      trigger: WorkflowTrigger.SCHEDULE,
      status: WorkflowStatus.ACTIVE,
      triggerConfig: null,
    });
    await expect(
      service.create('t1', 'u1', {
        name: 'Nightly sync',
        trigger: WorkflowTrigger.SCHEDULE,
        status: WorkflowStatus.ACTIVE,
        actions: [],
      } as never),
    ).rejects.toThrow(BadRequestException);
  });

  it('registers a repeatable job for a configured schedule', async () => {
    prisma.workflow.create.mockResolvedValue({
      id: 'wf1',
      trigger: WorkflowTrigger.SCHEDULE,
      status: WorkflowStatus.ACTIVE,
      triggerConfig: { everyMs: 3600000 },
    });
    await service.create('t1', 'u1', {
      name: 'Hourly sync',
      trigger: WorkflowTrigger.SCHEDULE,
      status: WorkflowStatus.ACTIVE,
      triggerConfig: { everyMs: 3600000 },
      actions: [],
    } as never);
    expect(queue.add).toHaveBeenCalledWith(
      QUEUES.WORKFLOWS,
      JOBS.RUN_SCHEDULED_WORKFLOW,
      expect.objectContaining({ workflowId: 'wf1' }),
      expect.objectContaining({ jobId: 'schedule-wf1', repeat: { every: 3600000 } }),
    );
  });

  it('starts a fresh execution when the scheduled job fires', async () => {
    prisma.workflow.findFirst.mockResolvedValueOnce({ id: 'wf1', name: 'Hourly sync' });
    await service.processScheduled({ data: { tenantId: 't1', workflowId: 'wf1' } } as never);
    expect(prisma.workflowExecution.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId: 't1', workflowId: 'wf1', status: 'RUNNING' }),
      }),
    );
    expect(queue.add).toHaveBeenCalledWith(
      QUEUES.WORKFLOWS,
      JOBS.RUN_WORKFLOW,
      expect.objectContaining({ executionId: 'exec1' }),
    );
  });
});
