import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailStatus, Prisma } from '@prisma/client';
import * as nodemailer from 'nodemailer';
import { Job } from 'bullmq';
import { PrismaService } from '@/prisma/prisma.service';
import { QueueService } from '@/queue/queue.service';
import { JOBS, QUEUES } from '@/queue/queue.constants';
import { AuditService } from '@/audit-logs/audit.service';
import { buildPaginatedResult, PaginationQueryDto } from '@/common/dto/pagination.dto';
import { AuthenticatedUser } from '@/common/decorators/current-user.decorator';
import { visibleParentWhere } from '@/common/visibility/visibility.util';
import { CreateEmailTemplateDto, SendEmailDto, UpdateEmailTemplateDto } from './dto/email.dto';

export interface EmailJobData {
  messageId: string;
  tenantId: string;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private transporter: nodemailer.Transporter | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  private getTransporter(): nodemailer.Transporter {
    if (this.transporter) return this.transporter;
    const driver = this.config.get<string>('mail.driver');
    if (driver === 'json' || this.config.get<string>('app.env') === 'test') {
      this.transporter = nodemailer.createTransport({ jsonTransport: true });
      return this.transporter;
    }
    this.transporter = nodemailer.createTransport({
      host: this.config.get<string>('mail.host'),
      port: this.config.get<number>('mail.port'),
      secure: this.config.get<boolean>('mail.secure'),
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
      auth: this.config.get<string>('mail.user')
        ? {
            user: this.config.get<string>('mail.user'),
            pass: this.config.get<string>('mail.password'),
          }
        : undefined,
    });
    return this.transporter;
  }

  /** Persists the message and queues it for background delivery. */
  async enqueue(
    tenantId: string,
    dto: SendEmailDto,
    createdById?: string,
    user?: AuthenticatedUser,
  ): Promise<{ id: string; status: EmailStatus }> {
    if (dto.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, tenantId, ...visibleParentWhere(user, 'customer') },
      });
      if (!customer) throw new NotFoundException('Customer is invalid.');
    }

    let html = dto.html;
    let subject = dto.subject;

    if (dto.templateSlug) {
      const template = await this.prisma.emailTemplate.findFirst({
        where: { tenantId, slug: dto.templateSlug, isActive: true },
      });
      if (!template) throw new NotFoundException('Email template not found or inactive.');
      subject = this.interpolate(template.subject, dto.variables ?? {});
      html = this.interpolate(template.html, dto.variables ?? {});
    }

    const message = await this.prisma.emailMessage.create({
      data: {
        tenantId,
        to: dto.to,
        cc: dto.cc,
        from: this.config.get<string>('mail.from'),
        subject,
        html,
        text: dto.text,
        templateId: dto.templateSlug ? dto.templateSlug : null,
        status: EmailStatus.QUEUED,
        metadata: dto.customerId
          ? ({ items: dto.metadata ?? [], customerId: dto.customerId } as Prisma.InputJsonValue)
          : (dto.metadata as Prisma.InputJsonValue),
        createdById,
      },
    });

    await this.queue.add(QUEUES.EMAIL, JOBS.SEND_EMAIL, {
      messageId: message.id,
      tenantId,
    } as EmailJobData);

    return { id: message.id, status: message.status };
  }

  private interpolate(template: string, variables: Record<string, unknown>): string {
    return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, key: string) =>
      variables[key] === undefined ? '' : String(variables[key]),
    );
  }

  /** BullMQ worker handler. Throwing keeps the job retryable. */
  async processSendEmail(job: Job<EmailJobData>): Promise<void> {
    const { messageId, tenantId } = job.data;
    const message = await this.prisma.emailMessage.findFirst({
      where: { id: messageId, tenantId },
    });
    if (!message) throw new Error(`Email message ${messageId} not found.`);
    if (message.status === EmailStatus.SENT || message.status === EmailStatus.DELIVERED) return;

    try {
      const info = await this.getTransporter().sendMail({
        from: message.from ?? this.config.get<string>('mail.from'),
        to: message.to,
        cc: message.cc ?? undefined,
        subject: message.subject,
        html: message.html ?? undefined,
        text: message.text ?? undefined,
      });
      await this.prisma.emailMessage.update({
        where: { id: message.id },
        data: {
          status: EmailStatus.SENT,
          providerMessageId: info.messageId,
          attempts: { increment: 1 },
          sentAt: new Date(),
          lastError: null,
        },
      });
    } catch (error) {
      const err = error as Error;
      await this.prisma.emailMessage.update({
        where: { id: message.id },
        data: {
          status: EmailStatus.FAILED,
          attempts: { increment: 1 },
          lastError: err.message.slice(0, 1000),
        },
      });
      throw err;
    }
  }

  /** Updates status from a provider delivery webhook, scoped to the owning tenant. */
  async handleDeliveryStatus(tenantId: string, providerMessageId: string, status: EmailStatus): Promise<void> {
    const updated = await this.prisma.emailMessage.updateMany({
      where: { tenantId, providerMessageId },
      data: { status },
    });
    await this.audit.record({
      tenantId,
      action: 'UPDATE',
      entityType: 'EmailMessage',
      changes: { providerMessageId, status },
    });
    if (updated.count === 0) {
      throw new NotFoundException('Email message not found for this tenant.');
    }
  }

  async findAll(tenantId: string, query: PaginationQueryDto) {
    const where = { tenantId };
    const [items, total] = await Promise.all([
      this.prisma.emailMessage.findMany({
        where,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.emailMessage.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findAllTemplates(tenantId: string, query: PaginationQueryDto) {
    const where = { tenantId };
    const [items, total] = await Promise.all([
      this.prisma.emailTemplate.findMany({
        where,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.emailTemplate.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findTemplate(tenantId: string, id: string) {
    const template = await this.prisma.emailTemplate.findFirst({ where: { id, tenantId } });
    if (!template) throw new NotFoundException('Email template not found.');
    return template;
  }

  async createTemplate(tenantId: string, actorId: string, dto: CreateEmailTemplateDto) {
    const template = await this.prisma.emailTemplate.create({
      data: {
        tenantId,
        name: dto.name,
        slug: dto.slug,
        subject: dto.subject,
        html: dto.html,
        variables: (dto.variables ?? []) as Prisma.InputJsonValue,
        isActive: dto.isActive ?? true,
      },
    });
    await this.audit.record({
      tenantId,
      actorId,
      action: 'CREATE',
      entityType: 'EmailTemplate',
      entityId: template.id,
    });
    return template;
  }

  async updateTemplate(tenantId: string, actorId: string, id: string, dto: UpdateEmailTemplateDto) {
    await this.findTemplate(tenantId, id);
    const template = await this.prisma.emailTemplate.update({
      where: { id },
      data: {
        ...dto,
        variables: dto.variables ? (dto.variables as Prisma.InputJsonValue) : undefined,
      },
    });
    await this.audit.record({
      tenantId,
      actorId,
      action: 'UPDATE',
      entityType: 'EmailTemplate',
      entityId: id,
    });
    return template;
  }

  async removeTemplate(tenantId: string, id: string, actorId: string) {
    await this.findTemplate(tenantId, id);
    await this.prisma.emailTemplate.delete({ where: { id } });
    await this.audit.record({
      tenantId,
      actorId,
      action: 'DELETE',
      entityType: 'EmailTemplate',
      entityId: id,
    });
  }
}
