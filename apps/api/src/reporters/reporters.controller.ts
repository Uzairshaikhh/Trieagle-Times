import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequireAnyPermission, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CreateReporterDto, UpdateReporterDto } from './dto/reporter.dto.js';
import { ReportersService } from './reporters.service.js';

@ApiTags('reporters')
@ApiBearerAuth()
@Controller('reporters')
export class ReportersController {
  constructor(private readonly svc: ReportersService) {}

  /** Byline pickers in the article editor need the list too. */
  @Get() @RequireAnyPermission('reporters.read', 'articles.create')
  list(@CurrentUser() u: AuthenticatedUser, @Query('includeInactive') includeInactive?: string) {
    return this.svc.list(includeInactive === 'true', u.permissions.has('reporters.read'));
  }
  @Post() @RequirePermissions('reporters.create')
  create(@Body() dto: CreateReporterDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.create(dto, u);
  }
  @Patch(':id') @RequirePermissions('reporters.update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateReporterDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.update(id, dto, u);
  }
}
