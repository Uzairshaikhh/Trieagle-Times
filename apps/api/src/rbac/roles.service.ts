import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { isPermission, PERMISSION_CATALOGUE, SENSITIVE_PERMISSIONS, type Permission } from '@trieagle/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { RbacService } from './rbac.service.js';
import type { CreateRoleDto, UpdateRoleDto } from './dto/role.dto.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';

function slugKey(name: string) {
  return 'CUSTOM_' + name.normalize('NFKD').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').toUpperCase().slice(0, 50);
}

/**
 * System roles are defined in code (@trieagle/shared) and re-synchronised by the seed,
 * so they are read-only here. The Super Admin creates CUSTOM roles from any combination
 * of catalogued permissions and assigns them to users.
 */
@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbac: RbacService,
    private readonly audit: AuditService,
  ) {}

  catalogue() {
    return Object.entries(PERMISSION_CATALOGUE).map(([module, def]) => ({
      module,
      label: def.label,
      permissions: def.actions.map((a) => {
        const key = `${module}.${a}` as Permission;
        return { key, action: a, sensitive: SENSITIVE_PERMISSIONS.includes(key) };
      }),
    }));
  }

  async list() {
    const roles = await this.prisma.role.findMany({
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } },
    });
    return roles.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      requiresMfa: r.requiresMfa,
      userCount: r._count.users,
      permissions: r.permissions.map((p) => p.permission.key).sort(),
    }));
  }

  private validatePermissions(keys: string[]): Permission[] {
    const invalid = keys.filter((k) => !isPermission(k));
    if (invalid.length) throw new BadRequestException({ message: 'Unknown permissions', code: 'UNKNOWN_PERMISSION', invalid });
    return keys as Permission[];
  }

  /** A role can never contain permissions its creator does not hold. */
  private assertHolds(actor: AuthenticatedUser, perms: Permission[]) {
    const missing = perms.filter((p) => !actor.permissions.has(p));
    if (missing.length) throw new ForbiddenException({ message: 'You cannot grant permissions you do not hold yourself', code: 'PRIVILEGE_ESCALATION', missing });
  }

  private async permissionIds(keys: Permission[]) {
    const rows = await this.prisma.permission.findMany({ where: { key: { in: keys } }, select: { id: true } });
    if (rows.length !== keys.length) throw new BadRequestException({ message: 'Permission catalogue not seeded. Run the seed.', code: 'CATALOGUE_OUT_OF_SYNC' });
    return rows.map((r) => r.id);
  }

  async create(dto: CreateRoleDto, actor: AuthenticatedUser) {
    const perms = this.validatePermissions(dto.permissions);
    this.assertHolds(actor, perms);
    // A role holding sensitive permissions must require two-factor authentication.
    const requiresMfa = dto.requiresMfa || perms.some((p) => SENSITIVE_PERMISSIONS.includes(p));
    const ids = await this.permissionIds(perms);
    const role = await this.prisma.role.create({
      data: {
        key: slugKey(dto.name),
        name: dto.name.trim(),
        description: dto.description,
        requiresMfa,
        isSystem: false,
        permissions: { create: ids.map((permissionId) => ({ permissionId })) },
      },
    });
    await this.audit.log({ action: 'role.create', actorId: actor.id, entityType: 'Role', entityId: role.id, metadata: { name: role.name, permissions: perms, requiresMfa } });
    return role;
  }

  async update(id: string, dto: UpdateRoleDto, actor: AuthenticatedUser) {
    const role = await this.prisma.role.findUnique({ where: { id }, include: { permissions: { include: { permission: true } } } });
    if (!role) throw new NotFoundException();
    if (role.isSystem) throw new ForbiddenException({ message: 'System roles are managed in code. Create a custom role instead.', code: 'SYSTEM_ROLE_READONLY' });

    const before = role.permissions.map((p) => p.permission.key).sort();
    const perms = dto.permissions ? this.validatePermissions(dto.permissions) : (before as Permission[]);
    this.assertHolds(actor, perms);
    const requiresMfa = (dto.requiresMfa ?? role.requiresMfa) || perms.some((p) => SENSITIVE_PERMISSIONS.includes(p));
    const ids = await this.permissionIds(perms);

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.rolePermission.createMany({ data: ids.map((permissionId) => ({ roleId: id, permissionId })) });
      return tx.role.update({ where: { id }, data: { name: dto.name?.trim(), description: dto.description, requiresMfa } });
    });
    this.rbac.invalidateAll();
    await this.audit.log({
      action: 'role.update',
      actorId: actor.id,
      entityType: 'Role',
      entityId: id,
      metadata: { before, after: [...perms].sort(), requiresMfa },
    });
    return updated;
  }

  async remove(id: string, actor: AuthenticatedUser) {
    const role = await this.prisma.role.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
    if (!role) throw new NotFoundException();
    if (role.isSystem) throw new ForbiddenException({ message: 'System roles cannot be deleted', code: 'SYSTEM_ROLE_READONLY' });
    if (role._count.users > 0) throw new ConflictException({ message: 'Unassign this role from all users first', code: 'ROLE_IN_USE' });
    await this.prisma.role.delete({ where: { id } });
    await this.audit.log({ action: 'role.delete', actorId: actor.id, entityType: 'Role', entityId: id, metadata: { name: role.name } });
  }

  async assign(userId: string, roleIds: string[], actor: AuthenticatedUser) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { roles: { include: { role: true } } } });
    if (!user) throw new NotFoundException();
    const roles = await this.prisma.role.findMany({ where: { id: { in: roleIds } }, include: { permissions: { include: { permission: true } } } });
    if (roles.length !== roleIds.length) throw new BadRequestException({ message: 'Unknown role', code: 'UNKNOWN_ROLE' });
    const granted = roles.flatMap((r) => r.permissions.map((p) => p.permission.key));
    const missing = granted.filter((p) => !actor.permissions.has(p as Permission));
    if (missing.length) throw new ForbiddenException({ message: 'You cannot grant permissions you do not hold yourself', code: 'PRIVILEGE_ESCALATION', missing });

    const wasSuper = user.roles.some((r) => r.role.key === 'SUPER_ADMIN');
    const staysSuper = roles.some((r) => r.key === 'SUPER_ADMIN');
    if (wasSuper && !staysSuper) {
      const supers = await this.prisma.userRole.count({ where: { role: { key: 'SUPER_ADMIN' }, user: { status: 'ACTIVE' } } });
      if (supers <= 1) throw new ConflictException({ message: 'Cannot remove the last active Super Admin', code: 'LAST_SUPER_ADMIN' });
    }
    if (userId === actor.id && wasSuper && !staysSuper)
      throw new ForbiddenException({ message: 'You cannot remove your own Super Admin role', code: 'SELF_DEMOTION' });

    await this.prisma.$transaction([
      this.prisma.userRole.deleteMany({ where: { userId } }),
      this.prisma.userRole.createMany({ data: roleIds.map((roleId) => ({ userId, roleId, assignedById: actor.id })) }),
    ]);
    this.rbac.invalidateUser(userId);
    await this.audit.log({
      action: 'user.roles.assign',
      actorId: actor.id,
      entityType: 'User',
      entityId: userId,
      metadata: { before: user.roles.map((r) => r.role.key), after: roles.map((r) => r.key) },
    });
  }
}
