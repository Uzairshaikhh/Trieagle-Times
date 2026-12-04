import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsIn, IsNumber, IsObject, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { CurrentUser, RequireAnyPermission, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { TemplatesService } from './templates.service.js';
import { DESIGN_MAX_BYTES, DesignLibraryService } from '../design-library/design-library.service.js';

class DuplicateDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
}
class UpdateTemplateDto {
  @IsOptional() @IsString() @Length(3, 120) name?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) styleTags?: string[];
}
class ReviewDto {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}
class StatusDto {
  @IsIn(['ACTIVE', 'ARCHIVED']) status!: 'ACTIVE' | 'ARCHIVED';
}
class EditionsDto {
  @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) editionIds!: string[];
}
class SpecDto {
  @IsObject() family!: Record<string, unknown>;
  @IsString() @Length(3, 500) note!: string;
}
class UploadDto {
  @IsString() @Length(3, 120) name!: string;
  @IsString() category!: string;
  @IsIn(['en', 'hi']) language!: 'en' | 'hi';
  @IsOptional() @Type(() => Number) @IsNumber() @Min(100) @Max(1200) widthMm?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(100) @Max(1200) heightMm?: number;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsIn(['house', 'source']) target?: 'house' | 'source';
}
class VersionDto {
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}
class ReconDto {
  @IsArray() @ArrayMaxSize(24) pages!: never[];
  @IsOptional() @IsObject() target?: Record<string, unknown>;
}

const upload = () => UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: DESIGN_MAX_BYTES + 1, files: 1, fields: 20 } }));

/** Template & design library (staff). Approval decisions need `templates.approve` (Super Admin). */
@ApiTags('templates')
@ApiBearerAuth()
@Controller()
export class TemplatesController {
  constructor(
    private readonly svc: TemplatesService,
    private readonly designs: DesignLibraryService,
  ) {}

  @Get('template-library') @RequireAnyPermission('templates.read', 'issues.create')
  list(@Query('status') status?: string, @Query('category') category?: string, @Query('language') language?: string, @Query('q') q?: string, @Query('editionId') editionId?: string, @Query('origin') origin?: string) {
    return this.svc.list({ status, category, language: language === 'en' || language === 'hi' ? language : undefined, q, editionId, origin: origin === 'system' || origin === 'custom' ? origin : undefined });
  }
  @Get('template-library-pending') @RequirePermissions('templates.approve')
  pending() {
    return this.svc.pending();
  }
  @Get('template-library/:id') @RequireAnyPermission('templates.read', 'issues.create')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.detail(id);
  }
  @Get('template-library/:id/family') @RequirePermissions('templates.read')
  family(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.familyOf(id);
  }
  @Post('template-library/:id/duplicate') @RequirePermissions('templates.create')
  duplicate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DuplicateDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.duplicate(id, dto.name, u);
  }
  @Patch('template-library/:id') @RequirePermissions('templates.update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTemplateDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.update(id, dto, u);
  }
  @Put('template-library/:id/spec') @RequirePermissions('templates.update')
  spec(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SpecDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.saveVersion(id, dto.family as never, dto.note, u);
  }
  @Post('template-library/:id/submit') @RequirePermissions('templates.update')
  submit(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.submit(id, u);
  }
  @Post('template-library/:id/review') @RequirePermissions('templates.approve')
  review(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.review(id, dto.decision, dto.note, u);
  }
  @Post('template-library/:id/status') @RequireAnyPermission('templates.archive', 'templates.approve')
  status(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setStatus(id, dto.status, u);
  }
  @Put('template-library/:id/editions') @RequirePermissions('templates.update')
  editions(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EditionsDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.assignEditions(id, dto.editionIds, u);
  }

  // ── Design uploads ──
  @Get('design-uploads') @RequirePermissions('templates.read')
  designList(@Query('status') status?: string, @Query('q') q?: string) {
    return this.designs.list({ status, q });
  }
  @Post('design-uploads') @RequirePermissions('templates.create') @ApiConsumes('multipart/form-data') @upload()
  designUpload(@Body() dto: UploadDto, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthenticatedUser) {
    return this.designs.upload(file, dto, u);
  }
  @Get('design-uploads/:id') @RequirePermissions('templates.read')
  design(@Param('id', ParseUUIDPipe) id: string) {
    return this.designs.detail(id);
  }
  @Get('design-uploads/:id/original') @RequirePermissions('templates.read')
  async original(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const f = await this.designs.original(id);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${(f.name ?? "design").replace(/["\\\r\n]/g, '_')}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    return new StreamableFile(f.stream);
  }
  @Post('design-uploads/:id/versions') @RequirePermissions('templates.create') @ApiConsumes('multipart/form-data') @upload()
  async designVersion(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VersionDto, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthenticatedUser) {
    const cur = await this.designs.detail(id);
    return this.designs.upload(file, { name: cur.name, category: cur.category, language: cur.language, notes: dto.notes ?? cur.notes ?? undefined }, u, id);
  }
  @Post('design-uploads/:id/pages') @RequirePermissions('templates.update') @ApiConsumes('multipart/form-data') @upload()
  designPages(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthenticatedUser) {
    return this.designs.addPages(id, file, undefined, u);
  }
  @Post('design-uploads/:id/pages/:n') @RequirePermissions('templates.update') @ApiConsumes('multipart/form-data') @upload()
  designReplacePage(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthenticatedUser) {
    return this.designs.addPages(id, file, n, u);
  }
  @Put('design-uploads/:id/reconstruction') @RequirePermissions('templates.update')
  reconstruction(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReconDto, @CurrentUser() u: AuthenticatedUser) {
    return this.designs.saveReconstruction(id, dto as never, u);
  }
  @Post('design-uploads/:id/build') @RequirePermissions('templates.update')
  build(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.designs.build(id, u);
  }
  @Post('design-uploads/:id/submit') @RequirePermissions('templates.update')
  designSubmit(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.designs.submit(id, u);
  }
  @Post('design-uploads/:id/archive') @RequirePermissions('templates.archive')
  designArchive(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.designs.archive(id, u);
  }
}
