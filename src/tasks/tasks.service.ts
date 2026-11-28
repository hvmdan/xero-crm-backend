import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Job } from 'bullmq';
import { NotificationChannel, Prisma, ReminderStatus, TaskPriority, TaskStatus } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AuditService } from '@/audit-logs/audit.service';
import { EventBusService } from '@/common/events/event-bus.service';
import { NotificationsService } from '@/notifications/notifications.service';
import { QueueService } from '@/queue/queue.service';
import { JOBS, QUEUES } from '@/queue/queue.constants';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { addVisibility, recordVisibilityWhere, relatedVisibilityWhere, visibleParentWhere } from '@/common/visibility/visibility.util';

import { CreateReminderDto, CreateTaskDto, ReminderInputDto, TaskQueryDto, UpdateTaskDto } from './dto/tasks.dto';

export interface ReminderJobData {
  tenantId: string;
  reminderId: string;
}

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBusService,
    private readonly notifications: NotificationsService,
    private readonly queue: QueueService,
  ) {}

  async findAll(tenantId: string, query: TaskQueryDto, user?: AuthenticatedUser) {
    const where: Prisma.TaskWhereInput = { tenantId };
    addVisibility(where, relatedVisibilityWhere(user, ['customer', 'lead', 'deal'], 'assigneeId'));
    if (query.status) where.status = query.status;
    if (query.priority) where.priority = query.priority;
    if (query.assigneeId) where.assigneeId = query.assigneeId;
    if (query.customerId) where.customerId = query.customerId;
    if (query.leadId) where.leadId = query.leadId;
    if (query.dealId) where.dealId = query.dealId;
    if (query.overdue) {
      where.dueAt = { lt: new Date() };
      where.status = { notIn: [TaskStatus.COMPLETED, TaskStatus.CANCELLED] };
    }
    if (query.dueBefore) where.dueAt = { ...(where.dueAt as object), lte: query.dueBefore };
    if (query.from || query.to) {
      where.createdAt = {
        ...(query.from ? { gte: query.from } : {}),
        ...(query.to ? { lte: query.to } : {}),
      };
    }
    if (query.search) where.title = { contains: query.search, mode: 'insensitive' };
    const sortable = ['createdAt', 'updatedAt', 'dueAt', 'priority', 'title'];
    const sortBy = sortable.includes(query.sortBy ?? '') ? query.sortBy! : 'createdAt';
    const [items, total] = await Promise.all([
      this.prisma.task.findMany({
        where,
        include: {
          assignee: { select: { id: true, firstName: true, lastName: true, email: true } },
          customer: { select: { id: true, companyName: true, firstName: true } },
          lead: { select: { id: true, firstName: true, lastName: true } },
          deal: { select: { id: true, name: true } },
          reminders: { orderBy: { remindAt: 'asc' } },
        },
        orderBy: { [sortBy]: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.task.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(tenantId: string, id: string, user?: AuthenticatedUser) {
    const task = await this.prisma.task.findFirst({
      where: { id, tenantId, ...(relatedVisibilityWhere(user, ['customer', 'lead', 'deal'], 'assigneeId') as Prisma.TaskWhereInput) },
      include: { reminders: { orderBy: { remindAt: 'asc' } }, assignee: { select: { id: true, email: true, firstName: true } } },
    });
    if (!task) throw new NotFoundException('Task not found.');
    return task;
  }

  private async validateRelations(tenantId: string, dto: Partial<CreateTaskDto>, user?: AuthenticatedUser) {
    const checks: [string | undefined, 'user' | 'customer' | 'contact' | 'lead' | 'deal'][] = [
      [dto.assigneeId, 'user'],
      [dto.customerId, 'customer'],
      [dto.contactId, 'contact'],
      [dto.leadId, 'lead'],
      [dto.dealId, 'deal'],
    ];
    for (const [id, kind] of checks) {
      if (!id) continue;
      let found: { id: string } | null = null;
      switch (kind) {
        case 'user':
          found = await this.prisma.user.findFirst({ where: { id, tenantId, ...visibleParentWhere(user, kind as 'customer' | 'contact' | 'lead' | 'deal') }, select: { id: true } });
          break;
        case 'customer':
          found = await this.prisma.customer.findFirst({ where: { id, tenantId, ...visibleParentWhere(user, kind as 'customer' | 'contact' | 'lead' | 'deal') }, select: { id: true } });
          break;
        case 'contact':
          found = await this.prisma.contact.findFirst({ where: { id, tenantId, ...visibleParentWhere(user, kind as 'customer' | 'contact' | 'lead' | 'deal') }, select: { id: true } });
          break;
        case 'lead':
          found = await this.prisma.lead.findFirst({ where: { id, tenantId, ...visibleParentWhere(user, kind as 'customer' | 'contact' | 'lead' | 'deal') }, select: { id: true } });
          break;
        case 'deal':
          found = await this.prisma.deal.findFirst({ where: { id, tenantId, ...visibleParentWhere(user, kind as 'customer' | 'contact' | 'lead' | 'deal') }, select: { id: true } });
          break;
      }
      if (!found) throw new BadRequestException(`Invalid ${kind}.`);
    }
  }

  private async scheduleReminder(tenantId: string, reminderId: string, remindAt: Date) {
    const delay = Math.max(0, remindAt.getTime() - Date.now());
    const jobId = await this.queue.addDelayed(
      QUEUES.REMINDERS,
      JOBS.PROCESS_REMINDER,
      { tenantId, reminderId } as ReminderJobData,
      delay,
      { jobId: `reminder-${reminderId}` },
    );
    await this.prisma.reminder.update({ where: { id: reminderId }, data: { jobId } });
  }

  async create(tenantId: string, actorId: string, dto: CreateTaskDto, user?: AuthenticatedUser) {
    await this.validateRelations(tenantId, dto, user);
    const reminders = dto.reminders ?? [];
    const task = await this.prisma.$transaction(async (tx) => {
      const created = await tx.task.create({
        data: {
          tenantId,
          title: dto.title,
          description: dto.description,
          status: dto.status ?? TaskStatus.PENDING,
          priority: dto.priority ?? TaskPriority.MEDIUM,
          dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
          assigneeId: dto.assigneeId,
          customerId: dto.customerId,
          contactId: dto.contactId,
          leadId: dto.leadId,
          dealId: dto.dealId,
          reminders: {
            create: reminders.map((reminder) => ({
              tenantId,
              remindAt: new Date(reminder.remindAt),
              channel: reminder.channel ?? NotificationChannel.IN_APP,
            })),
          },
        },
        include: { reminders: true },
      });
      return created;
    });

    for (const reminder of task.reminders) {
      await this.scheduleReminder(tenantId, reminder.id, reminder.remindAt);
    }

    if (task.assigneeId) {
      await this.notifications.notify(
        tenantId,
        task.assigneeId,
        'task.assigned',
        'A task was assigned to you',
        task.title,
        { taskId: task.id },
      );
    }
    this.events.emit({ type: 'task.created', tenantId, entityType: 'Task', entityId: task.id, actorId });
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Task', entityId: task.id });
    return this.findOne(tenantId, task.id);
  }

  async update(tenantId: string, actorId: string, id: string, dto: UpdateTaskDto, user?: AuthenticatedUser) {
    await this.findOne(tenantId, id, user);
    await this.validateRelations(tenantId, dto, user);
    const task = await this.prisma.task.update({
      where: { id },
      data: {
        ...dto,
        dueAt: dto.dueAt ? new Date(dto.dueAt) : undefined,
        reminders: undefined,
      } as Prisma.TaskUpdateInput,
    });
    if (dto.assigneeId && dto.assigneeId !== task.assigneeId) {
      await this.notifications.notify(tenantId, dto.assigneeId, 'task.assigned', 'A task was assigned to you', task.title, { taskId: id });
    }
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Task', entityId: id, changes: dto as unknown as Record<string, unknown> });
    this.events.emit({ type: 'task.updated', tenantId, entityType: 'Task', entityId: id, actorId });
    return this.findOne(tenantId, id, user);
  }

  async complete(tenantId: string, actorId: string, id: string, user?: AuthenticatedUser) {
    const task = await this.findOne(tenantId, id, user);
    const reminders = await this.prisma.reminder.findMany({ where: { tenantId, taskId: id, status: ReminderStatus.PENDING } });
    await Promise.all(
      reminders
        .filter((reminder) => reminder.jobId)
        .map((reminder) => this.queue.removeJob(QUEUES.REMINDERS, reminder.jobId!)),
    );
    const updated = await this.prisma.$transaction([
      this.prisma.task.update({
        where: { id },
        data: { status: TaskStatus.COMPLETED, completedAt: new Date() },
      }),
      this.prisma.reminder.updateMany({
        where: { tenantId, taskId: id, status: ReminderStatus.PENDING },
        data: { status: ReminderStatus.CANCELLED },
      }),
    ]);
    await this.audit.record({ tenantId, actorId, action: 'UPDATE', entityType: 'Task', entityId: id, changes: { status: 'COMPLETED' } });
    this.events.emit({ type: 'task.completed', tenantId, entityType: 'Task', entityId: id, actorId });
    return updated[0];
  }

  async addReminder(tenantId: string, actorId: string, taskId: string, dto: CreateReminderDto) {
    const task = await this.findOne(tenantId, taskId);
    const remindAt = new Date(dto.remindAt);
    const reminder = await this.prisma.reminder.create({
      data: {
        tenantId,
        taskId,
        remindAt,
        channel: dto.channel ?? NotificationChannel.IN_APP,
      },
    });
    await this.scheduleReminder(tenantId, reminder.id, remindAt);
    await this.audit.record({ tenantId, actorId, action: 'CREATE', entityType: 'Reminder', entityId: reminder.id });
    return this.prisma.reminder.findFirstOrThrow({ where: { id: reminder.id } });
  }

  async removeReminder(tenantId: string, actorId: string, taskId: string, reminderId: string) {
    const reminder = await this.prisma.reminder.findFirst({ where: { id: reminderId, tenantId, taskId } });
    if (!reminder) throw new NotFoundException('Reminder not found.');
    if (reminder.jobId) await this.queue.removeJob(QUEUES.REMINDERS, reminder.jobId);
    await this.prisma.reminder.delete({ where: { id: reminderId } });
    await this.audit.record({
      tenantId,
      actorId,
      action: 'DELETE',
      entityType: 'Reminder',
      entityId: reminderId,
    });
    return { deleted: true };
  }

  /** BullMQ worker handler for scheduled reminders. */
  async processReminder(job: Job<ReminderJobData>): Promise<void> {
    const { tenantId, reminderId } = job.data;
    const reminder = await this.prisma.reminder.findFirst({ where: { id: reminderId, tenantId } });
    if (!reminder) return;
    if (reminder.status !== ReminderStatus.PENDING) return;
    const task = await this.prisma.task.findFirst({ where: { id: reminder.taskId, tenantId } });
    if (!task || task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED) {
      await this.prisma.reminder.update({ where: { id: reminderId }, data: { status: ReminderStatus.CANCELLED } });
      return;
    }

    if (task.assigneeId) {
      await this.notifications.create(tenantId, {
        userId: task.assigneeId,
        type: 'task.reminder',
        channel: reminder.channel,
        title: 'Task reminder',
        body: task.title,
        data: { taskId: task.id, reminderId },
      });
    }
    await this.prisma.reminder.update({
      where: { id: reminderId },
      data: { status: ReminderStatus.SENT, sentAt: new Date() },
    });
    if (task.dueAt && task.dueAt < new Date()) {
      this.events.emit({ type: 'task.overdue', tenantId, entityType: 'Task', entityId: task.id, payload: { dueAt: task.dueAt } });
    }
  }

  async remove(tenantId: string, actorId: string, id: string, user?: AuthenticatedUser) {
    const task = await this.findOne(tenantId, id, user);
    const reminders = await this.prisma.reminder.findMany({ where: { tenantId, taskId: id, jobId: { not: null } } });
    await Promise.all(reminders.map((reminder) => this.queue.removeJob(QUEUES.REMINDERS, reminder.jobId!)));
    await this.prisma.task.delete({ where: { id: task.id } });
    this.events.emit({ type: 'task.deleted', tenantId, entityType: 'Task', entityId: id, actorId });
    await this.audit.record({ tenantId, actorId, action: 'DELETE', entityType: 'Task', entityId: id });
    return { deleted: true };
  }
}
