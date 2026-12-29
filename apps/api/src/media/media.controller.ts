import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, StreamableFile, UploadedFile, UseInterceptors, ForbiddenException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { refuseDirectOpen } from '../common/http/direct-open.js';
import { memoryStorage } from 'multer';
import { CurrentUser, Public, RequireAnyPermission, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { StorageService } from '../storage/storage.service.js';
import { MediaService } from './media.service.js';
import { FolderDto, MediaMetadataDto, MediaQueryDto, MoveMediaDto } from './dto/media.dto.js';

const UPLOAD_LIMIT_BYTES = Number(process.env.MEDIA_MAX_UPLOAD_MB ?? 40) * 1024 * 1024;

@ApiTags('media')
@ApiBearerAuth()
@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post()
  @RequirePermissions('media.upload')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: UPLOAD_LIMIT_BYTES, files: 1, fields: 10 } }))
  upload(@UploadedFile() file: Express.Multer.File | undefined, @Body() dto: MediaMetadataDto, @CurrentUser() user: AuthenticatedUser) {
    return this.media.upload(file, dto, user);
  }

  @Get()
  @RequirePermissions('media.read')
  list(@Query() q: MediaQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.media.list(q, user);
  }

  // ── Folders and organisation (declared before ':id' routes) ──
  @Get('folders')
  @RequirePermissions('media.read')
  folders() {
    return this.media.folders();
  }
  @Post('folders')
  @RequirePermissions('media.upload')
  createFolder(@Body() dto: FolderDto, @CurrentUser() user: AuthenticatedUser) {
    return this.media.createFolder(dto.name, dto.parentId, user);
  }
  @Patch('folders/:id')
  @RequirePermissions('media.update')
  renameFolder(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FolderDto, @CurrentUser() user: AuthenticatedUser) {
    return this.media.renameFolder(id, dto.name, user);
  }
  @Delete('folders/:id')
  @HttpCode(204)
  @RequirePermissions('media.delete')
  async deleteFolder(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    await this.media.deleteFolder(id, user);
  }
  @Post('move')
  @HttpCode(200)
  @RequireAnyPermission('media.update', 'media.upload')
  move(@Body() dto: MoveMediaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.media.moveTo(dto.ids, dto.folderId, user);
  }

  @Post(':id/version')
  @HttpCode(200)
  @RequirePermissions('media.update')
  useVersion(@Param('id', ParseUUIDPipe) id: string, @Body('version') version: string, @CurrentUser() user: AuthenticatedUser) {
    if (version !== 'auto' && version !== 'original') throw new ForbiddenException({ message: 'version must be auto or original', code: 'BAD_VERSION' });
    return this.media.useVersion(id, version, user);
  }
  @Post(':id/reprocess')
  @HttpCode(200)
  @RequirePermissions('media.update')
  reprocess(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.media.reprocess(id, user);
  }

  @Get(':id/usage')
  @RequirePermissions('media.read')
  usage(@Param('id', ParseUUIDPipe) id: string) {
    return this.media.usage(id);
  }

  @Post(':id/replace')
  @RequirePermissions('media.update')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: UPLOAD_LIMIT_BYTES, files: 1, fields: 5 } }))
  replace(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() user: AuthenticatedUser) {
    return this.media.replace(id, file, user);
  }

  @Get(':id')
  @RequirePermissions('media.read')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return this.media.view(await this.media.get(id));
  }

  @Patch(':id')
  @RequireAnyPermission('media.update', 'media.upload')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MediaMetadataDto, @CurrentUser() user: AuthenticatedUser) {
    return this.media.update(id, dto, user);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('media.delete')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.media.remove(id, user);
  }

  @Get(':id/original')
  @RequirePermissions('media.read')
  async original(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) res: Response) {
    const { stream, media } = await this.media.original(id, user);
    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(stream, { disposition: `attachment; filename="${encodeURIComponent(media.originalName ?? media.id)}"` });
  }
}

/** Serves derived renditions to <img> tags via signed, expiring URLs (no bearer token needed). */
@ApiTags('media')
@SkipThrottle()
@Controller('files')
export class FilesController {
  constructor(
    private readonly media: MediaService,
    private readonly storage: StorageService,
  ) {}

  @Public()
  @Get(':id/:rendition')
  async file(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('rendition') rendition: string,
    @Query('exp') exp: string,
    @Query('sig') sig: string,
    @Res({ passthrough: true }) res: Response,
    @Req() req: Request,
  ) {
    refuseDirectOpen(req.headers, res);
    if (!/^(thumb|web|print|audio|w(640|828|1024|1400)|(auto|original):[a-z]{2,12})$/.test(rendition) || !this.storage.verifyFileSignature(id, rendition, Number(exp), sig))
      throw new ForbiddenException({ message: 'Link expired or invalid', code: 'BAD_SIGNATURE' });
    if (rendition === 'print') {
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return new StreamableFile(await this.media.printRendition(id));
    }
    if (rendition === 'audio') {
      const m = await this.media.get(id).catch(() => null);
      res.setHeader('Content-Type', m?.mimeType ?? 'audio/mpeg');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return new StreamableFile(await this.media.rendition(id, 'audio'));
    }
    res.setHeader('Content-Type', 'image/webp');
    // Shown straight from the browser cache on repeat visits; refreshed in the background after an hour.
    res.setHeader('Cache-Control', 'private, max-age=3600, stale-while-revalidate=604800');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    const sized = /^w(\d+)$/.exec(rendition);
    return new StreamableFile(sized ? await this.media.sizedRendition(id, Number(sized[1])) : await this.media.rendition(id, rendition));
  }
}
