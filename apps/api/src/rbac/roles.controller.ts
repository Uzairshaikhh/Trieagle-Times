import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AssignRolesDto, CreateRoleDto, UpdateRoleDto } from './dto/role.dto.js';
import { RolesService } from './roles.service.js';

@ApiTags('rbac')
@ApiBearerAuth()
@Controller('rbac')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get('permissions')
  @RequirePermissions('roles.read')
  catalogue() {
    return this.roles.catalogue();
  }

  @Get('roles')
  @RequirePermissions('roles.read')
  list() {
    return this.roles.list();
  }

  @Post('roles')
  @RequirePermissions('roles.manage')
  create(@Body() dto: CreateRoleDto, @CurrentUser() user: AuthenticatedUser) {
    return this.roles.create(dto, user);
  }

  @Patch('roles/:id')
  @RequirePermissions('roles.manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRoleDto, @CurrentUser() user: AuthenticatedUser) {
    return this.roles.update(id, dto, user);
  }

  @Delete('roles/:id')
  @HttpCode(204)
  @RequirePermissions('roles.manage')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.roles.remove(id, user);
  }

  @Put('users/:userId/roles')
  @HttpCode(204)
  @RequirePermissions('roles.manage')
  assign(@Param('userId', ParseUUIDPipe) userId: string, @Body() dto: AssignRolesDto, @CurrentUser() user: AuthenticatedUser) {
    return this.roles.assign(userId, dto.roleIds, user);
  }
}
