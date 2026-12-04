import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@trieagle/database';
import { PrismaService } from '../prisma/prisma.service.js';
import type { RequestMeta } from '../common/http/request-context.js';

export interface AuditEntry {
  action: string;
  actorId?: string | null;
  entityType?: string;
  entityId?: string;
  metadata?: Prisma.InputJsonValue;
  meta?: Partial<RequestMeta>;
}

/** Append-only audit trail. Failures are logged but never break the user's request. */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  constructor(private readonly prisma: PrismaService) {}

  async log(e: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          action: e.action,
          actorId: e.actorId ?? null,
          entityType: e.entityType,
          entityId: e.entityId,
          metadata: e.metadata,
          ip: e.meta?.ip ?? null,
          userAgent: e.meta?.userAgent ?? null,
        },
      });
    } catch (err) {
      this.logger.error(`Failed to write audit log "${e.action}"`, err as Error);
    }
  }
}
