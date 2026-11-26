import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { NotificationChannel, NotificationStatus, Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { EmailService } from '@/email/email.service';
import { RedisService } from '@/redis/redis.service';
import { AuditService } from '@/audit-logs/audit.service';
import { ConfigService } from '@nestjs/config';
import { WhatsAppService } from '@/whatsapp/whatsapp.service';
import { buildPaginatedResult } from '@/common/dto/pagination.dto';
import { NotificationsGateway } from './notifications.gateway';
import { CreateNotificationDto, NotificationQueryDto, UpdatePreferencesDto } from './dto/notifications.dto';

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly redis: RedisService,
    private readonly gateway: NotificationsGateway,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
    private readonly whatsapp: WhatsAppService,
  ) {}

  async create(tenantId: string, dto: CreateNotificationDto) {
    const user = await this.prisma.user.findFirst({
      where: { id: dto.userId, tenantId },
      select: { id: true, email: true, firstName: true, phone: true },
    });
    if (!user) throw new BadRequestException('User does not belong to this tenant.');

    const preference = await this.prisma.notificationPreference.findFirst({
      where: {
        tenantId,
        userId: dto.userId,
        OR: [{ category: dto.type }, { category: 'all' }],
      },
    });
    if (preference && !preference.enabled) {
      return { skipped: true, reason: 'disabled-by-preference' };
    }

    const notification = await this.prisma.notification.create({
      data: {
        tenantId,
        userId: dto.userId,
        type: dto.type,
        channel: dto.channel,
        title: dto.title,
        body: dto.body,
        data: (dto.data ?? {}) as Prisma.InputJsonValue,
        status: NotificationStatus.PENDING,
      },
    });
    await this.audit.record({
      tenantId,
      actorId: dto.userId,
      action: 'CREATE',
      entityType: 'Notification',
      entityId: notification.id,
    });

    if (dto.channel === NotificationChannel.IN_APP) {
      this.gateway.sendToUser(tenantId, dto.userId, 'notification', notification);
      await this.prisma.notification.update({
        where: { id: notification.id },
        data: { status: NotificationStatus.SENT, sentAt: new Date() },
      });
      await this.redis.del(`notifications:unread:${tenantId}:${dto.userId}`);
      return { ...notification, status: NotificationStatus.SENT };
    }

    if (dto.channel === NotificationChannel.EMAIL) {
      await this.email.enqueue(tenantId, {
        to: user.email,
        subject: dto.title,
        html: `<p>${dto.body ?? dto.title}</p>`,
        metadata: [{ notificationId: notification.id }],
      });
      await this.prisma.notification.update({
        where: { id: notification.id },
        data: { status: NotificationStatus.SENT, sentAt: new Date() },
      });
      return { ...notification, status: NotificationStatus.SENT };
    }

    if (dto.channel === NotificationChannel.WHATSAPP) {
      const configured = Boolean(
        this.config.get<string>('whatsapp.accessToken') &&
          this.config.get<string>('whatsapp.phoneNumberId'),
      );
      if (!configured || !user.phone) {
        const failed = await this.prisma.notification.update({
          where: { id: notification.id },
          data: {
            status: NotificationStatus.FAILED,
            error: configured ? 'Recipient has no phone number.' : 'WhatsApp provider is not configured.',
          },
        });
        return failed;
      }
      try {
        const message = await this.whatsapp.send(tenantId, dto.userId, {
          to: user.phone,
          content: { body: dto.body ?? dto.title },
        });
        const sent = await this.prisma.notification.update({
          where: { id: notification.id },
          data: {
            status: NotificationStatus.SENT,
            sentAt: new Date(),
            data: { ...((dto.data ?? {}) as Record<string, unknown>), whatsappMessageId: message.id },
          },
        });
        return sent;
      } catch (error) {
        const failed = await this.prisma.notification.update({
          where: { id: notification.id },
          data: {
            status: NotificationStatus.FAILED,
            error: (error as Error).message.slice(0, 1000),
          },
        });
        return failed;
      }
    }

    // PUSH has no configured provider in this deployment. Fail explicitly
    // instead of leaving the record PENDING forever.
    const failed = await this.prisma.notification.update({
      where: { id: notification.id },
      data: { status: NotificationStatus.FAILED, error: 'Push provider is not configured.' },
    });
    return failed;
  }

  /** Convenience helper used by other services. */
  async notify(tenantId: string, userId: string, type: string, title: string, body?: string, data?: Record<string, unknown>) {
    if (!userId) return null;
    return this.create(tenantId, {
      userId,
      type,
      channel: NotificationChannel.IN_APP,
      title,
      body,
      data,
    });
  }

  async findAll(tenantId: string, userId: string, query: NotificationQueryDto) {
    const where: Prisma.NotificationWhereInput = {
      tenantId,
      userId,
      ...(query.unread ? { readAt: null } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.notification.count({ where }),
    ]);
    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async unreadCount(tenantId: string, userId: string) {
    return this.redis.remember(`notifications:unread:${tenantId}:${userId}`, 30, () =>
      this.prisma.notification.count({ where: { tenantId, userId, readAt: null } }),
    );
  }

  async findOne(tenantId: string, userId: string, id: string) {
    const notification = await this.prisma.notification.findFirst({ where: { id, tenantId, userId } });
    if (!notification) throw new NotFoundException('Notification not found.');
    return notification;
  }

  async remove(tenantId: string, userId: string, id: string) {
    await this.findOne(tenantId, userId, id);
    await this.prisma.notification.delete({ where: { id } });
    await this.redis.del(`notifications:unread:${tenantId}:${userId}`);
    await this.audit.record({
      tenantId,
      actorId: userId,
      action: 'DELETE',
      entityType: 'Notification',
      entityId: id,
    });
    return { deleted: true };
  }

  async markRead(tenantId: string, userId: string, id: string) {
    const notification = await this.prisma.notification.findFirst({ where: { id, tenantId, userId } });
    if (!notification) throw new NotFoundException('Notification not found.');
    const updated = await this.prisma.notification.update({
      where: { id },
      data: { readAt: new Date(), status: NotificationStatus.READ },
    });
    await this.redis.del(`notifications:unread:${tenantId}:${userId}`);
    await this.audit.record({
      tenantId,
      actorId: userId,
      action: 'UPDATE',
      entityType: 'Notification',
      entityId: id,
      changes: { read: true },
    });
    return updated;
  }

  async markAllRead(tenantId: string, userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { tenantId, userId, readAt: null },
      data: { readAt: new Date(), status: NotificationStatus.READ },
    });
    await this.redis.del(`notifications:unread:${tenantId}:${userId}`);
    await this.audit.record({
      tenantId,
      actorId: userId,
      action: 'UPDATE',
      entityType: 'Notification',
      changes: { markedRead: result.count },
    });
    return { marked: result.count };
  }

  preferences(tenantId: string, userId: string) {
    return this.prisma.notificationPreference.findMany({ where: { tenantId, userId } });
  }

  async setPreferences(tenantId: string, userId: string, dto: UpdatePreferencesDto) {
    await this.prisma.$transaction(
      dto.preferences.map((preference) =>
        this.prisma.notificationPreference.upsert({
          where: {
            userId_channel_category: {
              userId,
              channel: preference.channel,
              category: preference.category ?? 'all',
            },
          },
          update: { enabled: preference.enabled },
          create: {
            tenantId,
            userId,
            channel: preference.channel,
            category: preference.category ?? 'all',
            enabled: preference.enabled,
          },
        }),
      ),
    );
    await this.audit.record({
      tenantId,
      actorId: userId,
      action: 'UPDATE',
      entityType: 'NotificationPreference',
      changes: { preferences: dto.preferences },
    });
    return this.preferences(tenantId, userId);
  }
}
