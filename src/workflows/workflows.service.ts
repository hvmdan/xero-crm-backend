import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { Job } from 'bullmq';
import {
  ExecutionStatus,
  LeadStatus,
  NotificationChannel,
  Prisma,
  TaskPriority,
  WorkflowStatus,
  WorkflowTrigger,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EventBusService, DomainEvent } from '@/common/events/event-bus.service';
import { QueueService } from '@/queue/queue.service';
import { JOBS, QUEUES } from '@/queue/queue.constants';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { isAdministrator } from '@/common/guards/privileged-role.util';
import { LeadsService } from '@/leads/leads.service';
import { TasksService } from '@/tasks/tasks.service';
import { NotificationsService } from '@/notifications/notifications.service';
import { EmailService } from '@/email/email.service';
import { CreateWorkflowDto, ExecutionQueryDto, TriggerWorkflowDto, UpdateWorkflowDto, WorkflowActionDto, WorkflowConditionDto, WorkflowQueryDto } from './dto/workflows.dto';

export interface WorkflowJobData {
  tenantId: string;
  executionId: string;
}

const EVENT_TO_TRIGGER: Record<string, WorkflowTrigger> = {
  'lead.created': WorkflowTrigger.LEAD_CREATED,
  'lead.updated': WorkflowTrigger.LEAD_UPDATED,
  'lead.qualified': WorkflowTrigger.LEAD_QUALIFIED,
  'deal.created': WorkflowTrigger.DEAL_CREATED,
  'deal.stage.changed': WorkflowTrigger.DEAL_STAGE_CHANGED,
  'deal.won': WorkflowTrigger.DEAL_WON,
  'customer.created': WorkflowTrigger.CUSTOMER_CREATED,
  'task.created': WorkflowTrigger.TASK_CREATED,
  'task.overdue': WorkflowTrigger.TASK_OVERDUE,
  // Conversion is a qualification outcome; deal updates can change stage/value.
  'lead.converted': WorkflowTrigger.LEAD_QUALIFIED,
  'deal.updated': WorkflowTrigger.DEAL_STAGE_CHANGED,
};

@Injectable()
export class WorkflowsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBusService,
    private readonly queue: QueueService,
    private readonly leads: LeadsService,
    private readonly tasks: TasksService,
    private readonly notifications: NotificationsService,
    private readonly email: EmailService,
  ) {}

  onModuleInit(): void {
    this.events.onAny((event) => this.handleDomainEvent(event));
  }

  private async handleDomainEvent(event: DomainEvent): Promise<void> {
    const trigger = EVENT_TO_TRIGGER[event.type];
    if (!trigger) return;
    const workflows = await this.prisma.workflow.findMany({
      where: { tenantId: event.tenantId, trigger, status: WorkflowStatus.ACTIVE },
    });
    for (const workflow of workflows) {
      const conditions = (workflow.conditions as unknown as WorkflowConditionDto[]) ?? [];
      if (!this.evaluateConditions(conditions, event)) continue;
      await this.startExecution(workflow.id, {
        tenantId: event.tenantId,
        entityType: event.entityType,
        entityId: event.entityId,
        payload: {
          ...(event.payload as Record<string, unknown>),
          actorId: event.actorId,
          eventType: event.type,
        },
      });
    }
  }

  private evaluateConditions(
    conditions: WorkflowConditionDto[],
    event: DomainEvent,
  ): boolean {
    if (!conditions.length) return true;
    const context: Record<string, unknown> = {
      entityType: event.entityType,
      entityId: event.entityId,
      actorId: event.actorId,
      payload: (event.payload ?? {}) as Record<string, unknown>,
    };
    return conditions.every((condition) => {
      const actual = condition.field.split('.').reduce<unknown>((value, key) => {
        if (value && typeof value === 'object') return (value as Record<string, unknown>)[key];
        return undefined;
      }, context);
      return this.compare(actual, condition.operator, condition.value);
    });
  }

  private compare(actual: unknown, operator: string, expected: unknown): boolean {
    switch (operator) {
      case 'eq':
        return actual === expected;
      case 'neq':
        return actual !== expected;
      case 'gt':
        return Number(actual) > Number(expected);
      case 'gte':
        return Number(actual) >= Number(expected);
      case 'lt':
        return Number(actual) < Number(expected);
      case 'lte':
        return Number(actual) <= Number(expected);
      case 'contains':
        return String(actual ?? '').includes(String(expected));
      case 'in':
        return Array.isArray(expected) && expected.includes(actual);
      default:
        return false;
    }
  }

  private async startExecution(
    workflowId: string,
    data: { tenantId: string; entityType: string; entityId: string; payload?: Record<string, unknown> },
  ) {
    const execution = await this.prisma.workflowExecution.create({
      data: {
        tenantId: data.tenantId,
        workflowId,
        status: ExecutionStatus.RUNNING,
        triggerEntityType: data.entityType,
        triggerEntityId: data.entityId,
        payload: (data.payload ?? {}) as Prisma.InputJsonValue,
      },
    });
    await this.queue.add(QUEUES.WORKFLOWS, JOBS.RUN_WORKFLOW, {
      tenantId: data.tenantId,
      executionId: execution.id,
    } as WorkflowJobData);
    return execution;
  }

  /** Reads and validates the repeat configuration for SCHEDULE workflows. */
  private scheduleConfig(triggerConfig: Prisma.JsonValue | null): { cron?: string; everyMs?: number } {
    const config = (triggerConfig ?? {}) as Record<string, unknown>;
    const cron = typeof config.cron === 'string' ? config.cron.trim() : undefined;
    const everyMs = typeof config.everyMs === 'number' ? config.everyMs : undefined;
    if (!cron && !everyMs) {
      throw new BadRequestException('SCHEDULE workflows require triggerConfig.cron or triggerConfig.everyMs.');
    }
    if (cron && !/^\S+(?:\s+\S+){4}$/.test(cron)) {
      throw new BadRequestException('triggerConfig.cron must be a 5-field cron expression.');
    }
    if (everyMs !== undefined && everyMs < 60_000) {
      throw new BadRequestException('triggerConfig.everyMs must be at least 60000.');
    }
    return { cron, everyMs };
  }

  private async syncSchedule(tenantId: string, workflow: { id: string; trigger: WorkflowTrigger; status: WorkflowStatus; triggerConfig: Prisma.JsonValue | null }): Promise<void> {
    const jobId = `schedule-${workflow.id}`;
    await this.queue.removeJob(QUEUES.WORKFLOWS, jobId);
    if (workflow.trigger !== WorkflowTrigger.SCHEDULE || workflow.status !== WorkflowStatus.ACTIVE) return;
    const { cron, everyMs } = this.scheduleConfig(workflow.triggerConfig);
    await this.queue.add(
      QUEUES.WORKFLOWS,
      JOBS.RUN_SCHEDULED_WORKFLOW,
      { tenantId, workflowId: workflow.id } as { tenantId: string; workflowId: string },
      { jobId, repeat: cron ? { pattern: cron } : { every: everyMs } },
    );
  }

  /** BullMQ handler for a repeatable SCHEDULE job: starts a fresh execution. */
  async processScheduled(job: Job<{ tenantId: string; workflowId: string }>): Promise<void> {
    const { tenantId, workflowId } = job.data;
    const workflow = await this.prisma.workflow.findFirst({
      where: { id: workflowId, tenantId, trigger: WorkflowTrigger.SCHEDULE, status: WorkflowStatus.ACTIVE },
    });
    if (!workflow) return;
    await this.startExecution(workflowId, {
      tenantId,
      entityType: 'Workflow',
      entityId: workflowId,
      payload: { scheduled: true },
    });
  }

  async findAll(tenantId: string, query: WorkflowQueryDto) {
    const where: Prisma.WorkflowWhereInput = {
      tenantId,
      ...(query.trigger ? { trigger: query.trigger } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.workflow.findMany({
        where,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.workflow.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string) {
    const workflow = await this.prisma.workflow.findFirst({ where: { id, tenantId } });
    if (!workflow) throw new NotFoundException('Workflow not found.');
    return workflow;
  }

  async create(tenantId: string, actorId: string, dto: CreateWorkflowDto) {
    const exists = await this.prisma.workflow.findFirst({ where: { tenantId, name: dto.name } });
    if (exists) throw new BadRequestException('A workflow with this name already exists.');
    const workflow = await this.prisma.workflow.create({
      data: {
        tenantId,
        name: dto.name,
        description: dto.description,
        trigger: dto.trigger,
        triggerConfig: (dto.triggerConfig ?? {}) as Prisma.InputJsonValue,
        conditions: (dto.conditions ?? []) as unknown as Prisma.InputJsonValue,
        actions: dto.actions as unknown as Prisma.InputJsonValue,
        status: dto.status ?? WorkflowStatus.DRAFT,
        createdById: actorId,
      },
    });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Workflow', entityId: workflow.id });
    await this.syncSchedule(tenantId, workflow);
    return workflow;
  }

  async update(tenantId: string, actorId: string, id: string, dto: UpdateWorkflowDto) {
    await this.findOne(tenantId, id);
    const workflow = await this.prisma.workflow.update({
      where: { id },
      data: {
        name: dto.name,
        description: dto.description,
        trigger: dto.trigger,
        triggerConfig: dto.triggerConfig ? (dto.triggerConfig as Prisma.InputJsonValue) : undefined,
        conditions: dto.conditions ? (dto.conditions as unknown as Prisma.InputJsonValue) : undefined,
        actions: dto.actions ? (dto.actions as unknown as Prisma.InputJsonValue) : undefined,
        status: dto.status,
      },
    });
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Workflow', entityId: id });
    await this.syncSchedule(tenantId, workflow);
    return workflow;
  }

  async trigger(tenantId: string, actorId: string, workflowId: string, dto: TriggerWorkflowDto) {
    await this.findOne(tenantId, workflowId);
    return this.startExecution(workflowId, {
      tenantId,
      entityType: dto.entityType,
      entityId: dto.entityId,
      payload: { ...(dto.payload ?? {}), actorId },
    });
  }

  private executionVisibility(user?: AuthenticatedUser): Prisma.WorkflowExecutionWhereInput {
    if (!user || user.visibilityMode !== 'TEAM' || isAdministrator(user.roles)) return {};
    return { payload: { path: ['actorId'], equals: user.id } };
  }

  async executions(tenantId: string, query: ExecutionQueryDto, user?: AuthenticatedUser) {
    const where: Prisma.WorkflowExecutionWhereInput = {
      tenantId,
      ...(query.workflowId ? { workflowId: query.workflowId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...this.executionVisibility(user),
    };
    const [items, total] = await Promise.all([
      this.prisma.workflowExecution.findMany({
        where,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.workflowExecution.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async execution(tenantId: string, id: string, user?: AuthenticatedUser) {
    const execution = await this.prisma.workflowExecution.findFirst({
      where: { id, tenantId, ...this.executionVisibility(user) },
    });
    if (!execution) throw new NotFoundException('Workflow execution not found.');
    return execution;
  }

  async retry(tenantId: string, actorId: string, executionId: string, user?: AuthenticatedUser) {
    const execution = await this.execution(tenantId, executionId, user);
    if (execution.status !== ExecutionStatus.FAILED) {
      throw new BadRequestException('Only failed executions can be retried.');
    }
    await this.prisma.workflowExecution.update({
      where: { id: executionId },
      data: { status: ExecutionStatus.RUNNING, error: null, steps: [], startedAt: new Date(), finishedAt: null },
    });
    await this.queue.add(QUEUES.WORKFLOWS, JOBS.RUN_WORKFLOW, {
      tenantId,
      executionId,
    } as WorkflowJobData);
    await this.audit.record({
      tenantId,
      actorId,
      action: 'UPDATE',
      entityType: 'WorkflowExecution',
      entityId: executionId,
      changes: { retried: true },
    });
    return { retried: true };
  }

  /** BullMQ worker handler: executes workflow actions and records each step. */
  async processExecution(job: Job<WorkflowJobData>): Promise<void> {
    const { tenantId, executionId } = job.data;
    const execution = await this.prisma.workflowExecution.findFirst({ where: { id: executionId, tenantId } });
    if (!execution || execution.status !== ExecutionStatus.RUNNING) return;
    const workflow = await this.prisma.workflow.findFirst({ where: { id: execution.workflowId, tenantId } });
    if (!workflow) throw new Error('Workflow no longer exists.');

    const actions = (workflow.actions as unknown as WorkflowActionDto[]) ?? [];
    const steps: Record<string, unknown>[] = [];
    try {
      for (const action of actions) {
        const result = await this.executeAction(tenantId, execution, action);
        steps.push({ type: action.type, ok: true, result });
      }
      await this.prisma.workflowExecution.update({
        where: { id: executionId },
        data: {
          status: ExecutionStatus.SUCCESS,
          steps: steps as unknown as Prisma.InputJsonValue,
          finishedAt: new Date(),
        },
      });
    } catch (error) {
      const err = error as Error;
      await this.prisma.workflowExecution.update({
        where: { id: executionId },
        data: {
          status: ExecutionStatus.FAILED,
          steps: steps as unknown as Prisma.InputJsonValue,
          error: err.message.slice(0, 1000),
          finishedAt: new Date(),
        },
      });
      throw err;
    }
  }

  private async executeAction(
    tenantId: string,
    execution: { triggerEntityType: string | null; triggerEntityId: string | null; payload: Prisma.JsonValue },
    action: WorkflowActionDto,
  ): Promise<unknown> {
    const payload = (execution.payload ?? {}) as Record<string, unknown>;
    const entityType = execution.triggerEntityType ?? '';
    const entityId = execution.triggerEntityId ?? '';
    const config = action.config ?? {};

    switch (action.type) {
      case 'CREATE_TASK':
      case 'SCHEDULE_FOLLOWUP': {
        const dueAt =
          action.type === 'SCHEDULE_FOLLOWUP'
            ? new Date(Date.now() + Number(config.inDays ?? 1) * 86400000).toISOString()
            : (config.dueAt as string | undefined);
        return this.tasks.create(tenantId, String(payload.actorId ?? ''), {
          title: String(config.title ?? 'Follow-up'),
          description: config.description as string | undefined,
          priority: (config.priority as TaskPriority) ?? TaskPriority.MEDIUM,
          dueAt,
          assigneeId: (config.assigneeId as string) ?? undefined,
          customerId: entityType === 'Customer' ? entityId : undefined,
          leadId: entityType === 'Lead' ? entityId : undefined,
          dealId: entityType === 'Deal' ? entityId : undefined,
        });
      }
      case 'ASSIGN_LEAD': {
        if (entityType !== 'Lead' || !config.ownerId) {
          throw new Error('ASSIGN_LEAD requires a Lead trigger and ownerId.');
        }
        return this.leads.assign(tenantId, String(payload.actorId ?? ''), entityId, {
          ownerId: String(config.ownerId),
        });
      }
      case 'UPDATE_LEAD_STATUS': {
        if (entityType !== 'Lead' || !config.status) {
          throw new Error('UPDATE_LEAD_STATUS requires a Lead trigger and status.');
        }
        return this.leads.update(tenantId, String(payload.actorId ?? ''), entityId, {
          status: config.status as LeadStatus,
        });
      }
      case 'SEND_NOTIFICATION': {
        const userId = String(config.userId ?? payload.actorId ?? '');
        return this.notifications.create(tenantId, {
          userId,
          type: String(config.type ?? 'workflow.action'),
          channel: (config.channel as NotificationChannel) ?? NotificationChannel.IN_APP,
          title: String(config.title ?? 'Workflow notification'),
          body: config.body as string | undefined,
          data: { entityType, entityId },
        });
      }
      case 'SEND_EMAIL': {
        return this.email.enqueue(tenantId, {
          to: String(config.to ?? ''),
          subject: String(config.subject ?? 'Workflow notification'),
          html: config.html as string | undefined,
        });
      }
      default:
        throw new Error(`Unknown workflow action: ${action.type}`);
    }
  }

  async remove(tenantId: string, actorId: string, id: string) {
    await this.findOne(tenantId, id);
    await this.prisma.workflow.delete({ where: { id } });
    await this.queue.removeJob(QUEUES.WORKFLOWS, `schedule-${id}`);
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Workflow', entityId: id });
    return { deleted: true };
  }
}
