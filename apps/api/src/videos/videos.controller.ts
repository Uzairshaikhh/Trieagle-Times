import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentUser, Public, RequirePermissions } from '../common/decorators/auth.decorators.js';
import { StorageService } from '../storage/storage.service.js';
import { VideoUploadsService } from './video-uploads.service.js';
import { ExternalVideoDto, InitUploadDto, VideoListQuery, VideoMetaDto, VideoTransitionDto } from './videos.dto.js';
import { VideosService } from './videos.service.js';
import { refuseDirectOpen } from '../common/http/direct-open.js';

@ApiTags('videos')
@ApiBearerAuth()
@Controller()
export class VideosController {
  constructor(
    private readonly videos: VideosService,
    private readonly uploads: VideoUploadsService,
    private readonly storage: StorageService,
  ) {}

  // ── Library ──
  @Get('videos') @RequirePermissions('videos.read')
  list(@Query() q: VideoListQuery) {
    return this.videos.list(q);
  }
  @Get('videos/:id') @RequirePermissions('videos.read')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.videos.detail(id);
  }
  @Post('videos') @RequirePermissions('videos.create')
  createExternal(@Body() dto: ExternalVideoDto, @CurrentUser() u: AuthenticatedUser) {
    return this.videos.createExternal(dto, u);
  }
  @Patch('videos/:id') @RequirePermissions('videos.update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VideoMetaDto, @CurrentUser() u: AuthenticatedUser) {
    return this.videos.update(id, dto, u);
  }
  @Post('videos/:id/transitions') @HttpCode(200) @RequirePermissions('videos.update')
  transition(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VideoTransitionDto, @CurrentUser() u: AuthenticatedUser) {
    return this.videos.transition(id, dto.action, dto.note, dto.scheduledAt, u);
  }
  /** Shortcuts kept for older clients: same rules as the workflow (publishing needs `videos.publish`). */
  @Post('videos/:id/publish') @HttpCode(200) @RequirePermissions('videos.update')
  publish(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.videos.transition(id, 'publish', null, undefined, u);
  }
  @Post('videos/:id/unpublish') @HttpCode(200) @RequirePermissions('videos.update')
  unpublish(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.videos.transition(id, 'unpublish', null, undefined, u);
  }
  @Post('videos/:id/retry-processing') @HttpCode(200) @RequirePermissions('videos.update')
  retry(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.videos.retry(id, u);
  }
  @Delete('videos/:id') @HttpCode(204) @RequirePermissions('videos.delete')
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    await this.videos.remove(id, u);
  }

  // ── Resumable uploads ──
  @Get('video-uploads/limits') @RequirePermissions('videos.create')
  limits() {
    return this.uploads.limits();
  }
  @Post('video-uploads') @RequirePermissions('videos.create')
  init(@Body() dto: InitUploadDto, @CurrentUser() u: AuthenticatedUser) {
    return this.uploads.init(dto, u);
  }
  @Get('video-uploads/:id') @RequirePermissions('videos.create')
  status(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.uploads.status(id, u);
  }
  /** Raw chunk body (application/octet-stream). Uploads are exempt from the request rate limit. */
  @Put('video-uploads/:id/chunks/:index') @SkipThrottle() @RequirePermissions('videos.create')
  chunk(@Param('id', ParseUUIDPipe) id: string, @Param('index', ParseIntPipe) index: number, @Req() req: Request, @CurrentUser() u: AuthenticatedUser) {
    return this.uploads.chunk(id, index, req.body, u);
  }
  @Post('video-uploads/:id/complete') @HttpCode(200) @RequirePermissions('videos.create')
  complete(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.uploads.complete(id, u);
  }
  @Delete('video-uploads/:id') @RequirePermissions('videos.create')
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.uploads.cancel(id, u);
  }

  // ── Public playback ──
  /** Streams a web rendition with HTTP Range support (seeking; never a forced full download). */
  @Public() @SkipThrottle() @Get('public/video-file/:id/:name')
  async stream(@Param('id', ParseUUIDPipe) id: string, @Param('name') name: string, @Query('exp') exp: string | undefined, @Query('sig') sig: string | undefined, @Req() req: Request, @Res() res: Response) {
    refuseDirectOpen(req.headers, res);
    const { key, isPublic } = await this.videos.streamable(id, name.slice(0, 10), exp, sig);
    const total = await this.storage.size('media', key);
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
    let start = 0;
    let end = total - 1;
    if (m) {
      if (m[1] === '' && m[2] !== '') start = Math.max(0, total - Number(m[2]));
      else {
        start = Number(m[1] || 0);
        if (m[2]) end = Math.min(Number(m[2]), total - 1);
      }
      if (start > end || start >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`);
        return res.end();
      }
      end = Math.min(end, start + 8 * 1024 * 1024 - 1); // serve at most 8 MB per range request
    }
    const r = await this.storage.getRange('media', key, start, end);
    res.status(m ? 206 : 200);
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Length', String(r.end - r.start + 1));
    if (m) res.setHeader('Content-Range', `bytes ${r.start}-${r.end}/${total}`);
    res.setHeader('Cache-Control', isPublic ? 'public, max-age=86400' : 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    r.stream.pipe(res);
  }

  /** Counts one real play (sent once per page view by the player). */
  @Public() @Post('public/video-view/:id') @HttpCode(200)
  view(@Param('id', ParseUUIDPipe) id: string) {
    return this.videos.countView(id);
  }
}
