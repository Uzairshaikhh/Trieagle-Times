import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { RESUME_MAX_BYTES } from '@trieagle/shared';
import { CurrentUser, Public, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { requestMeta } from '../common/http/request-context.js';
import { CareersService } from './careers.service.js';
import { ApplicationNotesDto, ApplicationQueryDto, ApplicationStatusDto, ApplyDto, CareersSettingsDto, JobPostDto, JobQueryDto, UpdateJobPostDto } from './dto/careers.dto.js';

@ApiTags('careers')
@ApiBearerAuth()
@Controller('careers')
export class CareersController {
  constructor(private readonly svc: CareersService) {}

  @Get('jobs') @RequirePermissions('careers.read')
  jobs(@Query() q: JobQueryDto) {
    return this.svc.listJobs(q);
  }
  @Get('jobs/:id') @RequirePermissions('careers.read')
  job(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.getJob(id);
  }
  @Post('jobs') @RequirePermissions('careers.create')
  create(@Body() dto: JobPostDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.createJob(dto, u);
  }
  @Patch('jobs/:id') @RequirePermissions('careers.update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateJobPostDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.updateJob(id, dto, u);
  }
  @Post('jobs/:id/publish') @HttpCode(200) @RequirePermissions('careers.publish')
  publish(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.publishJob(id, u);
  }
  @Post('jobs/:id/close') @HttpCode(200) @RequirePermissions('careers.close')
  close(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.closeJob(id, u);
  }

  @Get('applications') @RequirePermissions('applications.read')
  applications(@Query() q: ApplicationQueryDto) {
    return this.svc.listApplications(q);
  }
  @Get('applications/:id') @RequirePermissions('applications.read')
  application(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.getApplication(id, u);
  }
  @Patch('applications/:id/status') @RequirePermissions('applications.update_status')
  status(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ApplicationStatusDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setStatus(id, dto.status, dto.note, u);
  }
  @Patch('applications/:id/notes') @RequirePermissions('applications.update_status')
  notes(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ApplicationNotesDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setNotes(id, dto.internalNotes, u);
  }
  @Get('applications/:id/resume') @RequirePermissions('applications.download_resume')
  async resume(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser, @Res({ passthrough: true }) res: Response) {
    const r = await this.svc.resume(id, u);
    res.setHeader('Content-Type', r.mime);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(r.stream, { disposition: `attachment; filename="${r.filename}"` });
  }
  @Delete('applications/:id') @HttpCode(204) @RequirePermissions('applications.delete')
  erase(@Param('id', ParseUUIDPipe) id: string, @Query('reason') reason: string | undefined, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.erase(id, reason?.slice(0, 300), u);
  }

  @Get('settings') @RequirePermissions('careers.read')
  async settings() {
    return { retentionMonths: await this.svc.retentionMonths() };
  }
  @Put('settings') @RequirePermissions('settings.update_system')
  setSettings(@Body() dto: CareersSettingsDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setRetentionMonths(dto.retentionMonths, u);
  }
}

/** Public vacancy listing and application form (no login). */
@ApiTags('public')
@Controller('public/careers')
export class PublicCareersController {
  constructor(private readonly svc: CareersService) {}

  @Public() @Get('jobs')
  jobs(@Query('language') language?: string) {
    return this.svc.publicJobs(language === 'hi' || language === 'en' ? language : undefined);
  }

  @Public() @Get('jobs/:slug')
  job(@Param('slug') slug: string) {
    return this.svc.publicJob(slug);
  }

  @Public()
  // Default 5 applications per hour per IP (configurable for large offices behind one NAT).
  @Throttle({ default: { limit: Number(process.env.CAREERS_APPLY_LIMIT_PER_HOUR ?? 5), ttl: 3_600_000 } })
  @Post('jobs/:slug/apply')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('resume', { storage: memoryStorage(), limits: { fileSize: RESUME_MAX_BYTES + 1, files: 1, fields: 20 } }))
  apply(@Param('slug') slug: string, @Body() dto: ApplyDto, @UploadedFile() file: Express.Multer.File | undefined, @Req() req: Request) {
    return this.svc.apply(slug, dto, file, requestMeta(req));
  }
}
