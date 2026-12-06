import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUrl, Length, Max, MaxLength, Min } from 'class-validator';
import { CurrentUser, RequireAnyPermission, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { ExpandService } from './expand.service.js';

class SourceDto {
  @IsString() @Length(3, 200) title!: string;
  @IsIn(['PRESS_RELEASE', 'DOCUMENT', 'OFFICIAL_RECORD', 'INTERVIEW_NOTES', 'REPORTER_NOTES', 'OTHER']) kind!: string;
  @IsString() @Length(20, 60_000) content!: string;
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(500) url?: string | null;
}
class VerifyDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
class ProposeDto {
  @IsOptional() @IsInt() @Min(60) @Max(500) targetWords?: number;
}
class ApplyDto {
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(3000, { each: true }) paragraphs!: string[];
  @IsInt() @Min(1) expectedVersion!: number;
}

/** Verified source material and AI-assisted expansion of short stories (see ExpandService). */
@ApiTags('articles')
@ApiBearerAuth()
@Controller('articles/:id')
export class ExpandController {
  constructor(private readonly svc: ExpandService) {}

  @Get('sources') @RequireAnyPermission('articles.read', 'articles.read_own')
  sources(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.sources(id, u);
  }
  @Post('sources') @RequireAnyPermission('articles.update', 'articles.update_own')
  add(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SourceDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.addSource(id, dto, u);
  }
  @Post('sources/:sid/verify') @HttpCode(200) @RequireAnyPermission('articles.review', 'articles.approve')
  verify(@Param('id', ParseUUIDPipe) id: string, @Param('sid', ParseUUIDPipe) sid: string, @Body() dto: VerifyDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.verifySource(id, sid, dto.note, u);
  }
  @Delete('sources/:sid') @RequireAnyPermission('articles.update', 'articles.update_own')
  remove(@Param('id', ParseUUIDPipe) id: string, @Param('sid', ParseUUIDPipe) sid: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.removeSource(id, sid, u);
  }
  @Post('expand') @HttpCode(200) @RequireAnyPermission('articles.update', 'articles.update_own')
  propose(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ProposeDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.propose(id, dto, u);
  }
  @Post('expand/apply') @HttpCode(200) @RequireAnyPermission('articles.update', 'articles.update_own')
  apply(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ApplyDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.apply(id, dto, u);
  }
  @Post('expand/approve') @HttpCode(200) @RequirePermissions('articles.approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.approve(id, u);
  }
}
