import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import type { Prisma } from '@trieagle/database';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { RbacService } from '../rbac/rbac.service.js';
import { PasswordService } from '../auth/password.service.js';
import { TokenService } from '../auth/token.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { paginate } from '../common/dto/pagination.dto.js';
import { dominates, missingFrom, temporaryPassword } from './escalation.js';
import type { CreateUserDto, UpdateUserDto, UserQueryDto } from './dto/user.dto.js';

const USER_SELECT = {
  id: true,
  email: true,
  displayName: true,
  status: true,
  preferredLanguage: true,
  mfaEnabled: true,
  mustChangePassword: true,
  lastLoginAt: true,
  lockedUntil: true,
  createdAt: true,
  roles: { select: { role: { select: { id: true, key: true, name: true, requiresMfa: true } } } },
  reporter: { select: { id: true, slug: true } },
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rbac: RbacService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
  ) {}

  private shape(u: Prisma.UserGetPayload<{ select: typeof USER_SELECT }>) {
    return { ...u, roles: u.roles.map((r) => r.role) };
  }

  async list(q: UserQueryDto) {
    const where: Prisma.UserWhereInput = {
      status: q.status,
      roles: q.roleId ? { some: { roleId: q.roleId } } : undefined,
      ...(q.q ? { OR: [{ email: { contains: q.q, mode: 'insensitive' } }, { displayName: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({ where, select: USER_SELECT, orderBy: [{ status: 'asc' }, { displayName: 'asc' }], ...paginate(q) }),
      this.prisma.user.count({ where }),
    ]);
    return { items: items.map((u) => this.shape(u)), total, page: q.page, pageSize: q.pageSize };
  }

  async get(id: string) {
    const u = await this.prisma.user.findUnique({ where: { id }, select: USER_SELECT });
    if (!u) throw new NotFoundException();
    return this.shape(u);
  }

  private async rolePermissions(roleIds: string[]) {
    const roles = await this.prisma.role.findMany({ where: { id: { in: roleIds } }, include: { permissions: { include: { permission: true } } } });
    if (roles.length !== roleIds.length) throw new BadRequestException({ message: 'Unknown role', code: 'UNKNOWN_ROLE' });
    return { roles, permissions: roles.flatMap((r) => r.permissions.map((p) => p.permission.key)) };
  }

  /** Throws unless the actor holds every permission the roles would grant. */
  private async assertCanGrant(actor: AuthenticatedUser, roleIds: string[]) {
    const { roles, permissions } = await this.rolePermissions(roleIds);
    const missing = missingFrom(actor.permissions, permissions);
    if (missing.length)
      throw new ForbiddenException({ message: 'You cannot grant permissions you do not hold yourself', code: 'PRIVILEGE_ESCALATION', missing });
    return roles;
  }

  /** Throws unless the actor holds every permission the target user has. */
  private async assertDominates(actor: AuthenticatedUser, targetId: string) {
    const target = await this.rbac.getAuthorization(targetId);
    if (!dominates(actor.permissions, target.permissions))
      throw new ForbiddenException({ message: 'You cannot manage a user with more access than you', code: 'TARGET_OUTRANKS_ACTOR' });
    return target;
  }

  async create(dto: CreateUserDto, actor: AuthenticatedUser) {
    if (dto.roleIds.length === 0) throw new BadRequestException({ message: 'Assign at least one role', code: 'NO_ROLE' });
    const roles = await this.assertCanGrant(actor, dto.roleIds);
    const tempPassword = temporaryPassword(randomInt);
    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        displayName: dto.displayName,
        preferredLanguage: dto.preferredLanguage ?? 'en',
        passwordHash: await this.passwords.hash(tempPassword),
        mustChangePassword: true,
        createdById: actor.id,
        roles: { create: dto.roleIds.map((roleId) => ({ roleId, assignedById: actor.id })) },
      },
      select: USER_SELECT,
    });
    await this.audit.log({ action: 'user.create', actorId: actor.id, entityType: 'User', entityId: user.id, metadata: { email: user.email, roles: roles.map((r) => r.key) } });
    // The temporary password is returned exactly once and never stored in plain text.
    return { user: this.shape(user), temporaryPassword: tempPassword };
  }

  async update(id: string, dto: UpdateUserDto, actor: AuthenticatedUser) {
    const before = await this.get(id);
    if (id !== actor.id) await this.assertDominates(actor, id);
    if (dto.status && dto.status !== before.status) {
      if (!actor.permissions.has('users.deactivate')) throw new ForbiddenException({ message: 'You cannot change account status', code: 'PERMISSION_DENIED' });
      if (id === actor.id) throw new ForbiddenException({ message: 'You cannot change your own account status', code: 'SELF_STATUS' });
    }
    if (dto.roleIds) {
      if (id === actor.id) throw new ForbiddenException({ message: 'You cannot change your own roles', code: 'SELF_ROLES' });
      await this.assertCanGrant(actor, dto.roleIds);
      if (dto.roleIds.length === 0) throw new BadRequestException({ message: 'Assign at least one role', code: 'NO_ROLE' });
    }
    const losingSuper =
      before.roles.some((r) => r.key === 'SUPER_ADMIN') &&
      ((dto.roleIds && !(await this.prisma.role.count({ where: { id: { in: dto.roleIds }, key: 'SUPER_ADMIN' } }))) || (dto.status && dto.status !== 'ACTIVE'));
    if (losingSuper) {
      const supers = await this.prisma.userRole.count({ where: { role: { key: 'SUPER_ADMIN' }, user: { status: 'ACTIVE' } } });
      if (supers <= 1) throw new ConflictException({ message: 'Cannot remove or disable the last active Super Admin', code: 'LAST_SUPER_ADMIN' });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { displayName: dto.displayName, status: dto.status, preferredLanguage: dto.preferredLanguage } });
      if (dto.roleIds) {
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({ data: dto.roleIds.map((roleId) => ({ userId: id, roleId, assignedById: actor.id })) });
      }
    });
    if (dto.status && dto.status !== 'ACTIVE') await this.tokens.revokeAllForUser(id, `status_${dto.status.toLowerCase()}`);
    this.rbac.invalidateUser(id);
    const after = await this.get(id);
    await this.audit.log({
      action: 'user.update',
      actorId: actor.id,
      entityType: 'User',
      entityId: id,
      metadata: {
        changes: {
          displayName: dto.displayName !== undefined ? [before.displayName, after.displayName] : undefined,
          status: dto.status ? [before.status, after.status] : undefined,
          roles: dto.roleIds ? [before.roles.map((r) => r.key), after.roles.map((r) => r.key)] : undefined,
        },
      } as Prisma.InputJsonValue,
    });
    return after;
  }

  async resetMfa(id: string, actor: AuthenticatedUser) {
    if (id === actor.id) throw new ForbiddenException({ message: 'Use Account security to manage your own two-factor settings', code: 'SELF_MFA_RESET' });
    await this.get(id);
    await this.assertDominates(actor, id);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaPendingEnc: null, mfaEnrolledAt: null, mfaLastUsedStep: null } }),
      this.prisma.mfaRecoveryCode.deleteMany({ where: { userId: id } }),
    ]);
    await this.tokens.revokeAllForUser(id, 'mfa_reset');
    await this.audit.log({ action: 'user.mfa.reset', actorId: actor.id, entityType: 'User', entityId: id });
  }

  async resetPassword(id: string, actor: AuthenticatedUser) {
    if (id === actor.id) throw new ForbiddenException({ message: 'Use Account security to change your own password', code: 'SELF_PASSWORD_RESET' });
    await this.get(id);
    await this.assertDominates(actor, id);
    const tempPassword = temporaryPassword(randomInt);
    await this.prisma.user.update({
      where: { id },
      data: { passwordHash: await this.passwords.hash(tempPassword), mustChangePassword: true, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null },
    });
    await this.tokens.revokeAllForUser(id, 'password_reset');
    await this.audit.log({ action: 'user.password.reset', actorId: actor.id, entityType: 'User', entityId: id });
    return { temporaryPassword: tempPassword };
  }
}
