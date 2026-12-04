import { Injectable, Logger } from '@nestjs/common';
import type { Permission } from '@trieagle/shared';
import { PrismaService } from '../prisma/prisma.service.js';

export interface NotificationInput {
  type: string;
  title: string;
  body?: string;
  link?: string;
}

/** In-app notifications. Delivery failures never break the action that triggered them. */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  constructor(private readonly prisma: PrismaService) {}

  async toUsers(userIds: string[], n: NotificationInput) {
    const ids = [...new Set(userIds)];
    if (!ids.length) return;
    try {
      await this.prisma.notification.createMany({ data: ids.map((userId) => ({ userId, ...n })) });
    } catch (e) {
      this.logger.error(`Notification "${n.type}" failed`, e as Error);
    }
  }

  /** Every active user whose roles grant `permission`, optionally excluding someone (e.g. the actor). */
  async toPermission(permission: Permission, n: NotificationInput, exclude?: string) {
    const users = await this.prisma.user.findMany({
      where: { status: 'ACTIVE', id: exclude ? { not: exclude } : undefined, roles: { some: { role: { permissions: { some: { permission: { key: permission } } } } } } },
      select: { id: true },
    });
    await this.toUsers(users.map((u) => u.id), n);
  }

  list(userId: string, unreadOnly: boolean) {
    return Promise.all([
      this.prisma.notification.findMany({ where: { userId, readAt: unreadOnly ? null : undefined }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]).then(([items, unread]) => ({ items, unread }));
  }

  async markRead(userId: string, id?: string) {
    await this.prisma.notification.updateMany({ where: { userId, readAt: null, ...(id ? { id } : {}) }, data: { readAt: new Date() } });
  }
}
