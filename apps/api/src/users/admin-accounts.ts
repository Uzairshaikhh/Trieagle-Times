import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsEmail, IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { ALL_PERMISSIONS, SENSITIVE_PERMISSIONS, type Permission } from '@trieagle/shared';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RbacService } from '../rbac/rbac.service.js';
import { UsersService } from './users.service.js';

/**
 * Powers that stay with Super Admins; never part of a Normal Admin profile: platform
 * configuration, and final newspaper authority (approval, publication, e-paper release,
 * and every PDF download — admins preview inside the platform).
 */
export const SUPER_ADMIN_ONLY: readonly Permission[] = ['roles.manage', 'settings.update_system', 'issues.approve', 'issues.publish', 'issues.export_print', 'issues.export_proof', 'epaper.publish', 'epaper.replace', 'templates.approve', 'languages.manage', 'pages.publish'];
export const NORMAL_ADMIN_ROLE_PREFIX = 'NORMAL_ADMIN__';

class CreateAdminDto {
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail() @MaxLength(254) email!: string;
  @ApiProperty() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(2, 80) displayName!: string;
  @ApiProperty({ type: [String] }) @IsArray() @ArrayUnique() @ArrayMaxSize(400) @IsString({ each: true }) permissions!: string[];
  @ApiPropertyOptional({ enum: ['en', 'hi'] }) @IsOptional() @IsIn(['en', 'hi']) preferredLanguage?: 'en' | 'hi';
}
class AdminPermissionsDto {
  @ApiProperty({ type: [String] }) @IsArray() @ArrayUnique() @ArrayMaxSize(400) @IsString({ each: true }) permissions!: string[];
}

@Injectable()
export class AdminAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly rbac: RbacService,
    private readonly audit: AuditService,
  ) {}

  private clean(perms: string[]): Permission[] {
    const unknown = perms.filter((p) => !(ALL_PERMISSIONS as string[]).includes(p));
    if (unknown.length) throw new BadRequestException({ message: `Unknown permission(s): ${unknown.join(', ')}`, code: 'UNKNOWN_PERMISSION' });
    const reserved = perms.filter((p) => (SUPER_ADMIN_ONLY as string[]).includes(p));
    if (reserved.length) throw new BadRequestException({ message: `Reserved for Super Admins: ${reserved.join(', ')}`, code: 'SUPER_ADMIN_ONLY' });
    if (!perms.length) throw new BadRequestException({ message: 'Choose at least one permission', code: 'NO_PERMISSIONS' });
    const set = new Set(perms as Permission[]);
    set.add('dashboard.read' as Permission);
    set.add('notifications.read' as Permission);
    return [...set];
  }

  async list() {
    const rows = await this.prisma.user.findMany({
      where: { roles: { some: { role: { key: { startsWith: NORMAL_ADMIN_ROLE_PREFIX } } } } },
      orderBy: [{ status: 'asc' }, { displayName: 'asc' }],
      select: { id: true, email: true, displayName: true, status: true, mfaEnabled: true, lastLoginAt: true, createdAt: true, roles: { select: { role: { select: { id: true, key: true, permissions: { select: { permission: { select: { key: true } } } } } } } } },
    });
    return rows.map(({ roles, ...u }) => {
      const r = roles.find((x) => x.role.key.startsWith(NORMAL_ADMIN_ROLE_PREFIX))!.role;
      return { ...u, roleId: r.id, permissions: r.permissions.map((p) => p.permission.key).sort() };
    });
  }

  async create(dto: CreateAdminDto, actor: AuthenticatedUser) {
    const perms = this.clean(dto.permissions);
    if (await this.prisma.user.findUnique({ where: { email: dto.email } })) throw new ConflictException({ message: 'An account with this email already exists', code: 'EMAIL_TAKEN' });
    const short = randomUUID().slice(0, 8);
    const ids = (await this.prisma.permission.findMany({ where: { key: { in: perms } }, select: { id: true } })).map((p) => p.id);
    const role = await this.prisma.role.create({
      data: {
        key: `${NORMAL_ADMIN_ROLE_PREFIX}${short}`,
        name: `Normal Admin · ${dto.displayName} (${short})`,
        description: 'Access profile of one Normal Admin account. Managed by Super Admins under Admin accounts.',
        isSystem: false,
        requiresMfa: true,
        permissions: { create: ids.map((permissionId) => ({ permissionId })) },
      },
    });
    try {
      const res = await this.users.create({ email: dto.email, displayName: dto.displayName, roleIds: [role.id], preferredLanguage: dto.preferredLanguage } as never, actor);
      await this.audit.log({ action: 'admin.create', actorId: actor.id, entityType: 'User', entityId: res.user.id, metadata: { permissions: perms, sensitive: perms.filter((p) => SENSITIVE_PERMISSIONS.includes(p)) } });
      return res;
    } catch (e) {
      await this.prisma.role.delete({ where: { id: role.id } }).catch(() => undefined);
      throw e;
    }
  }

  async setPermissions(userId: string, permissions: string[], actor: AuthenticatedUser) {
    const perms = this.clean(permissions);
    const link = await this.prisma.userRole.findFirst({ where: { userId, role: { key: { startsWith: NORMAL_ADMIN_ROLE_PREFIX } } }, include: { role: { include: { permissions: { include: { permission: true } } } } } });
    if (!link) throw new NotFoundException({ message: 'Not a Normal Admin account', code: 'NOT_AN_ADMIN' });
    if (userId === actor.id) throw new ForbiddenException({ message: 'You cannot change your own permissions', code: 'SELF_PERMISSIONS' });
    const before = link.role.permissions.map((p) => p.permission.key).sort();
    const ids = (await this.prisma.permission.findMany({ where: { key: { in: perms } }, select: { id: true } })).map((p) => p.id);
    await this.prisma.$transaction([this.prisma.rolePermission.deleteMany({ where: { roleId: link.roleId } }), this.prisma.rolePermission.createMany({ data: ids.map((permissionId) => ({ roleId: link.roleId, permissionId })) })]);
    this.rbac.invalidateUser(userId);
    await this.audit.log({ action: 'admin.permissions.update', actorId: actor.id, entityType: 'User', entityId: userId, metadata: { added: perms.filter((p) => !before.includes(p)), removed: before.filter((p) => !(perms as string[]).includes(p)) } });
    return (await this.list()).find((a) => a.id === userId);
  }
}

/** Super Admin → Admin accounts. Only Super Admins hold `roles.manage`. */
@ApiTags('admin-accounts')
@ApiBearerAuth()
@Controller('admin-accounts')
export class AdminAccountsController {
  constructor(private readonly svc: AdminAccountsService) {}

  @Get() @RequirePermissions('roles.manage', 'users.read')
  list() {
    return this.svc.list();
  }
  @Post() @RequirePermissions('roles.manage', 'users.create')
  create(@Body() dto: CreateAdminDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.create(dto, u);
  }
  @Put(':id/permissions') @RequirePermissions('roles.manage', 'users.update')
  setPermissions(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdminPermissionsDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setPermissions(id, dto.permissions, u);
  }
}
