import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, MaxLength, Min, Max } from 'class-validator';
import { Transform } from 'class-transformer';
import type { Response } from 'express';
import { CurrentUser, Public, RequireAnyPermission, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { PrintService } from './print.service.js';
import { IssueWorkflowService } from './issue-workflow.service.js';
import { HindiIssueService } from './hindi-issue.service.js';
import { EpaperImportService } from './epaper-import.service.js';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';

class TransitionDto {
  @IsString() @Length(2, 40) action!: string;
  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value)) @IsString() @MaxLength(4000) comment?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(64) @IsInt({ each: true }) @Min(1, { each: true }) @Max(64, { each: true }) pages?: number[];
}

class VisibilityDto {
  @IsBoolean() visible!: boolean;
  @IsOptional() @IsString() @MaxLength(1000) reason?: string;
}

class ImportEpaperDto {
  @IsString() @Length(36, 36) editionId!: string;
  @IsString() @Length(10, 10) issueDate!: string;
  @IsOptional() @Transform(({ value }) => (value === '' ? null : value)) @IsString() @Length(10, 10) periodEnd?: string | null;
  @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(100000) issueNumber!: number;
  @IsOptional() @Transform(({ value }) => (value === '' || value == null ? null : Number(value))) @IsInt() @Min(1) @Max(1000) volumeNumber?: number | null;
}

class EpaperPolicyDto {
  @IsBoolean() allowPdfDownload!: boolean;
}

class ExportDto {
  @IsIn(['PROOF', 'PRINT']) kind!: 'PROOF' | 'PRINT';
  @IsOptional() @IsBoolean() cropMarks?: boolean;
  /** PROOF only: false = no "PROOF — NOT FOR PRINT" watermark (Super Admin / print-file permission). */
  @IsOptional() @IsBoolean() watermark?: boolean;
}

/** Print production: preflight, proof and print PDFs (Phase 9). */
@ApiTags('print')
@ApiBearerAuth()
@Controller()
export class PrintController {
  constructor(
    private readonly print: PrintService,
    private readonly workflow: IssueWorkflowService,
    private readonly hindi: HindiIssueService,
    private readonly epaperImport: EpaperImportService,
  ) {}

  /** An old issue (made outside the system) uploaded as a PDF into the e-paper archive. */
  @Post('epaper-archives/import') @RequirePermissions('epaper.publish', 'epaper.replace')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 65 * 1024 * 1024, files: 1, fields: 10 } }))
  importEpaper(@UploadedFile() file: { buffer: Buffer; originalname: string } | undefined, @Body() dto: ImportEpaperDto, @CurrentUser() u: AuthenticatedUser) {
    return this.epaperImport.importPdf(file, dto, u);
  }
  @Delete('epaper-archives/:id/import') @RequirePermissions('epaper.publish', 'epaper.replace')
  removeImported(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.epaperImport.remove(id, u);
  }

  /** The automatic Hindi edition of an English issue (or the English issue of a Hindi edition). */
  @Get('newspapers/:id/hindi-edition') @RequirePermissions('issues.read')
  hindiEdition(@Param('id', ParseUUIDPipe) id: string) {
    return this.hindi.status(id);
  }
  /** Make (or remake, if not yet published) the Hindi edition of a published English issue now. */
  @Post('newspapers/:id/hindi-edition') @RequirePermissions('issues.approve')
  async makeHindiEdition(@Param('id', ParseUUIDPipe) id: string) {
    const s = await this.hindi.status(id);
    if (s.hindi?.status === 'PUBLISHED') return { ...s, message: 'The Hindi edition is already published.' };
    this.hindi.start(id, { force: true });
    return { ...(await this.hindi.status(id)), building: true, message: 'Making the Hindi edition. This takes a few minutes.' };
  }

  /** Workflow moves; permissions per action are checked in the shared workflow rules. */
  @Post('newspapers/:id/transitions') @RequirePermissions('issues.read')
  transition(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TransitionDto, @CurrentUser() u: AuthenticatedUser) {
    return this.workflow.transition(id, dto.action, dto.comment ?? undefined, dto.pages ?? [], u);
  }

  @Get('epaper-archives') @RequirePermissions('epaper.read')
  epaperList() {
    return this.print.epaperList();
  }

  @Post('epaper-archives/:id/visibility') @RequirePermissions('epaper.publish')
  epaperVisibility(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VisibilityDto, @CurrentUser() u: AuthenticatedUser) {
    return this.print.setEpaperVisibility(id, dto.visible, dto.reason, u);
  }

  @Post('epaper-policy') @RequirePermissions('settings.update_system')
  epaperPolicy(@Body() dto: EpaperPolicyDto, @CurrentUser() u: AuthenticatedUser) {
    return this.print.setEpaperPolicy(dto.allowPdfDownload, u);
  }

  /** Data for the print route, authorised by a short-lived render token (used by the renderer). */
  @Public() @SkipThrottle() @Get('print-data/:id')
  data(@Param('id', ParseUUIDPipe) id: string, @Query('token') token: string) {
    return this.print.printData(id, token);
  }

  @Post('newspapers/:id/preflight') @RequireAnyPermission('issues.export_proof', 'issues.submit')
  preflight(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.print.preflight(id, u);
  }
  @Get('newspapers/:id/preflight') @RequirePermissions('issues.read')
  reports(@Param('id', ParseUUIDPipe) id: string) {
    return this.print.reports(id);
  }
  @Post('newspapers/:id/exports') @RequirePermissions('issues.export_proof')
  export(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ExportDto, @CurrentUser() u: AuthenticatedUser) {
    return this.print.export(id, dto.kind, dto.cropMarks ?? dto.kind === 'PRINT', u, dto.watermark !== false);
  }
  @Get('newspapers/:id/exports') @RequirePermissions('issues.read')
  exports(@Param('id', ParseUUIDPipe) id: string) {
    return this.print.exports(id);
  }
  @Get('exports/:exportId/download') @RequirePermissions('issues.export_proof')
  async download(@Param('exportId', ParseUUIDPipe) exportId: string, @CurrentUser() u: AuthenticatedUser, @Res({ passthrough: true }) res: Response) {
    const f = await this.print.download(exportId, u);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.setHeader('Content-Length', String(f.size));
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(f.stream);
  }
  /** A short-lived link the browser downloads directly (see PrintService.downloadLink). */
  @Post('exports/:exportId/link') @RequirePermissions('issues.export_proof')
  link(@Param('exportId', ParseUUIDPipe) exportId: string, @CurrentUser() u: AuthenticatedUser) {
    return this.print.downloadLink(exportId, u);
  }
  @Public() @SkipThrottle() @Get('exports/:exportId/file')
  async file(@Param('exportId', ParseUUIDPipe) exportId: string, @Query('exp') exp: string, @Query('sig') sig: string, @Res({ passthrough: true }) res: Response) {
    const f = await this.print.signedFile(exportId, exp, sig);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.setHeader('Content-Length', String(f.size));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    return new StreamableFile(f.stream);
  }
}
