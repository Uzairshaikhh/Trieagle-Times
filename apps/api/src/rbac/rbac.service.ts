import { Injectable } from '@nestjs/common';
import { isPermission, type Permission } from '@trieagle/shared';
import { PrismaService } from '../prisma/prisma.service.js';

export interface Authorization {
  roles: { key: string; name: string }[];
  permissions: ReadonlySet<Permission>;
  requiresMfa: boolean;
}

const TTL_MS = 30_000;

/**
 * Resolves a user's effective permissions (union of all assigned roles).
 * Results are cached per process for 30 s and invalidated on role changes made through
 * this instance. In a multi-instance deployment the TTL bounds staleness; a Redis
 * pub/sub invalidation channel is planned with the user-management module.
 */
@Injectable()
export class RbacService {
  private cache = new Map<string, { expires: number; value: Authorization }>();

  constructor(private readonly prisma: PrismaService) {}

  async getAuthorization(userId: string): Promise<Authorization> {
    const hit = this.cache.get(userId);
    if (hit && hit.expires > Date.now()) return hit.value;

    const roles = await this.prisma.role.findMany({
      where: { users: { some: { userId } } },
      select: { key: true, name: true, requiresMfa: true, permissions: { select: { permission: { select: { key: true } } } } },
    });
    const permissions = new Set<Permission>();
    for (const r of roles) for (const rp of r.permissions) if (isPermission(rp.permission.key)) permissions.add(rp.permission.key);

    const value: Authorization = {
      roles: roles.map((r) => ({ key: r.key, name: r.name })),
      permissions,
      requiresMfa: roles.some((r) => r.requiresMfa),
    };
    this.cache.set(userId, { expires: Date.now() + TTL_MS, value });
    return value;
  }

  invalidateUser(userId: string) {
    this.cache.delete(userId);
  }

  invalidateAll() {
    this.cache.clear();
  }
}
