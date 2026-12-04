import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { NotificationsService } from './notifications.service.js';

@ApiTags('notifications')
@ApiBearerAuth()
@SkipThrottle()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly svc: NotificationsService) {}

  @Get() @RequirePermissions('notifications.read')
  list(@CurrentUser() u: AuthenticatedUser, @Query('unread') unread?: string) {
    return this.svc.list(u.id, unread === 'true');
  }
  @Post('read-all') @HttpCode(204) @RequirePermissions('notifications.read')
  readAll(@CurrentUser() u: AuthenticatedUser) {
    return this.svc.markRead(u.id);
  }
  @Post(':id/read') @HttpCode(204) @RequirePermissions('notifications.read')
  read(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.markRead(u.id, id);
  }
}
