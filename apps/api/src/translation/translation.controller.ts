import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, DefaultValuePipe } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import type { SubjectType, TFields } from '@trieagle/database';
import type { Cue, TranslationEngine } from '@trieagle/shared';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentUser, Public, RequirePermissions } from '../common/decorators/auth.decorators.js';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { TranslationPublicService } from './translation-public.service.js';
import { TranslationService } from './translation.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.normalize('NFC').trim() : value);
const LANG = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;

class EngineToggle {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsString() @MaxLength(200) endpoint?: string;
  @IsOptional() @IsString() @MaxLength(80) @Matches(/^[\w.:/-]+$/) model?: string;
}
class EnginesDto {
  @IsOptional() @ValidateNested() @Type(() => EngineToggle) INDICTRANS2?: EngineToggle;
  @IsOptional() @ValidateNested() @Type(() => EngineToggle) LIBRETRANSLATE?: EngineToggle;
  @IsOptional() @ValidateNested() @Type(() => EngineToggle) OLLAMA?: EngineToggle;
}
class ReviewDto {
  @IsOptional() @IsBoolean() secondPersonForSensitive?: boolean;
}
class AutoDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
}
class SettingsDto {
  @IsOptional() @ValidateNested() @Type(() => EnginesDto) engines?: EnginesDto;
  @IsOptional() @ValidateNested() @Type(() => ReviewDto) review?: ReviewDto;
  @IsOptional() @ValidateNested() @Type(() => AutoDto) auto?: AutoDto;
  @IsOptional() @ValidateNested() @Type(() => AutoDto) autoHindi?: AutoDto;
}
class LicenceDto {
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 120) name!: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(5, 1000) note!: string;
}
class AddLanguageDto {
  @ApiProperty() @Matches(LANG) code!: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(2, 60) name!: string;
  @ApiProperty() @Transform(trim) @IsString() @Length(1, 60) nativeName!: string;
  @ApiProperty() @Matches(/^[A-Z][a-z]{3}$/) script!: string;
  @ApiProperty() @IsIn(['ltr', 'rtl']) direction!: 'ltr' | 'rtl';
  @ApiPropertyOptional() @IsOptional() @Matches(/^[a-z]{3}_[A-Z][a-z]{3}$/) indicCode?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['indian', 'international']) group?: 'indian' | 'international';
}
class UpdateLanguageDto {
  @IsOptional() @IsBoolean() websiteEnabled?: boolean;
  @IsOptional() @IsInt() @Min(0) sortOrder?: number;
}
class PairDto {
  @ApiProperty() @Matches(LANG) source!: string;
  @ApiProperty() @Matches(LANG) target!: string;
  @ApiProperty() @IsIn(['INDICTRANS2', 'LIBRETRANSLATE', 'OLLAMA']) engine!: TranslationEngine;
}
class TestDto {
  @IsOptional() @IsString() @MaxLength(2000) text?: string;
}
class VerifyDto {
  @ApiProperty() @IsIn([true]) confirmed!: true;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(1000) notes?: string;
}
class EnabledDto {
  @ApiProperty() @IsBoolean() enabled!: boolean;
}
class TermDto {
  @IsOptional() @Transform(trim) @IsString() @Length(2, 200) term?: string;
  @IsOptional() @IsBoolean() doNotTranslate?: boolean;
  @IsOptional() @IsObject() translations?: Record<string, string>;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) note?: string | null;
}
class RequestDto {
  @ApiProperty() @IsIn(['ARTICLE', 'VIDEO', 'GALLERY', 'PAGE', 'CATEGORY', 'UI']) subjectType!: SubjectType;
  @ApiPropertyOptional() @IsOptional() @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) ids?: string[];
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') categoryId?: string;
  @ApiProperty() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(40) @Matches(LANG, { each: true }) targets!: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() force?: boolean;
}
class EditDto {
  @ApiProperty() @IsObject() fields!: TFields;
}
class SubUploadDto {
  @ApiProperty() @Matches(LANG) language!: string;
  @ApiProperty() @IsString() @Length(10, 2_000_000) text!: string;
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(80) label?: string;
}
class SubTranslateDto {
  @ApiProperty() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(40) @Matches(LANG, { each: true }) targets!: string[];
}
class SubEditDto {
  @IsOptional() @IsArray() @ArrayMaxSize(5000) cues?: Cue[];
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) label?: string;
}

@ApiTags('translation')
@ApiBearerAuth()
@Controller()
export class TranslationController {
  constructor(private readonly svc: TranslationService) {}

  // Settings, engines, languages, pairs — Super Admin (languages.manage); read for translators.
  @Get('translation/settings') @RequirePermissions('translations.read')
  settings() {
    return this.svc.settings();
  }
  @Put('translation/settings') @RequirePermissions('languages.manage')
  setSettings(@Body() dto: SettingsDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setSettings(dto as never, u);
  }
  @Post('translation/libretranslate-licence') @HttpCode(200) @RequirePermissions('languages.manage')
  licence(@Body() dto: LicenceDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.recordLibreLicence(dto, u);
  }
  @Get('translation/engines') @RequirePermissions('translations.read')
  engines() {
    return this.svc.engineStatus();
  }
  @Get('translation/overview') @RequirePermissions('translations.read')
  overview() {
    return this.svc.overview();
  }
  @Get('translation/languages') @RequirePermissions('translations.read')
  languages() {
    return this.svc.languages();
  }
  @Post('translation/languages') @RequirePermissions('languages.manage')
  addLanguage(@Body() dto: AddLanguageDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.addLanguage(dto, u);
  }
  /** Automatic mode: one click — tests the engine into this language and switches it on for the website. */
  @Post('translation/languages/:code/switch-on') @HttpCode(200) @RequirePermissions('languages.manage')
  switchOn(@Param('code') code: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.switchOn(code, u);
  }
  @Patch('translation/languages/:code') @RequirePermissions('languages.manage')
  updateLanguage(@Param('code') code: string, @Body() dto: UpdateLanguageDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.updateLanguage(code, dto, u);
  }
  @Get('translation/pairs') @RequirePermissions('translations.read')
  pairs() {
    return this.svc.pairs();
  }
  @Post('translation/pairs') @RequirePermissions('languages.manage')
  createPair(@Body() dto: PairDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.createPair(dto, u);
  }
  @Post('translation/pairs/:id/test') @HttpCode(200) @RequirePermissions('languages.manage')
  test(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TestDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.testPair(id, dto.text, u);
  }
  @Post('translation/pairs/:id/verify') @HttpCode(200) @RequirePermissions('languages.manage')
  verify(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VerifyDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.verifyPair(id, dto, u);
  }
  @Patch('translation/pairs/:id') @RequirePermissions('languages.manage')
  setPair(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EnabledDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setPairEnabled(id, dto.enabled, u);
  }
  @Delete('translation/pairs/:id') @HttpCode(204) @RequirePermissions('languages.manage')
  deletePair(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.deletePair(id, u);
  }

  // Glossary — translators maintain it.
  @Get('translation/glossary') @RequirePermissions('translations.read')
  glossary() {
    return this.svc.glossary();
  }
  @Post('translation/glossary') @RequirePermissions('translations.review')
  addTerm(@Body() dto: TermDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.upsertTerm(null, dto, u);
  }
  @Patch('translation/glossary/:id') @RequirePermissions('translations.review')
  editTerm(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TermDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.upsertTerm(id, dto, u);
  }
  @Delete('translation/glossary/:id') @HttpCode(204) @RequirePermissions('translations.review')
  deleteTerm(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.deleteTerm(id, u);
  }

  // Translations
  @Post('translations/request') @HttpCode(200) @RequirePermissions('translations.create')
  request(@Body() dto: RequestDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.request(dto, u);
  }
  @Get('translations') @RequirePermissions('translations.read')
  list(@Query('status') status?: string, @Query('target') target?: string, @Query('type') type?: string, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page = 1) {
    return this.svc.list({ status, target, type, page });
  }
  @Get('translations/for/:type/:id') @RequirePermissions('translations.read')
  forSubject(@Param('type') type: string, @Param('id') id: string) {
    return this.svc.forSubject(type, id);
  }
  @Get('translations/:id') @RequirePermissions('translations.read')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(id);
  }
  @Get('translations/:id/versions/:v') @RequirePermissions('translations.read')
  version(@Param('id', ParseUUIDPipe) id: string, @Param('v', ParseIntPipe) v: number) {
    return this.svc.version(id, v);
  }
  @Patch('translations/:id') @RequirePermissions('translations.review')
  edit(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EditDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.edit(id, dto.fields, u);
  }
  @Post('translations/:id/reviewed') @HttpCode(200) @RequirePermissions('translations.review')
  reviewed(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.markReviewed(id, u);
  }
  @Post('translations/:id/approve') @HttpCode(200) @RequirePermissions('translations.approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.approve(id, u);
  }
  @Post('translations/:id/publish') @HttpCode(200) @RequirePermissions('translations.publish')
  publish(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.publish(id, u);
  }
  @Post('translations/:id/unpublish') @HttpCode(200) @RequirePermissions('translations.publish')
  unpublish(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.unpublish(id, u);
  }
  @Post('translations/:id/retry') @HttpCode(200) @RequirePermissions('translations.create')
  retry(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.retry(id, u);
  }
  @Post('translations/:id/create-article') @HttpCode(200) @RequirePermissions('translations.publish', 'articles.create')
  createArticle(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.createArticle(id, u);
  }

  // Subtitles of uploaded videos
  @Get('videos/:id/subtitles') @RequirePermissions('videos.read')
  subtitles(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.subtitles(id);
  }
  @Post('videos/:id/subtitles') @RequirePermissions('videos.update')
  upload(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SubUploadDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.uploadSubtitles(id, dto, u);
  }
  @Post('videos/:id/subtitles/from-transcript') @RequirePermissions('videos.update')
  fromTranscript(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.subtitlesFromTranscript(id, u);
  }
  @Post('videos/:id/subtitles/:track/translate') @HttpCode(200) @RequirePermissions('videos.update', 'translations.create')
  translateTrack(@Param('id', ParseUUIDPipe) id: string, @Param('track', ParseUUIDPipe) track: string, @Body() dto: SubTranslateDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.translateSubtitles(id, track, dto.targets, u);
  }
  @Patch('videos/:id/subtitles/:track') @RequirePermissions('videos.update')
  editTrack(@Param('id', ParseUUIDPipe) id: string, @Param('track', ParseUUIDPipe) track: string, @Body() dto: SubEditDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.editSubtitles(id, track, dto, u);
  }
  @Post('videos/:id/subtitles/:track/approve') @HttpCode(200) @RequirePermissions('videos.publish')
  approveTrack(@Param('id', ParseUUIDPipe) id: string, @Param('track', ParseUUIDPipe) track: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.approveSubtitles(id, track, u);
  }
  @Delete('videos/:id/subtitles/:track') @HttpCode(204) @RequirePermissions('videos.update')
  deleteTrack(@Param('id', ParseUUIDPipe) id: string, @Param('track', ParseUUIDPipe) track: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.deleteSubtitles(id, track, u);
  }
}

class StringsDto {
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsString({ each: true }) @MaxLength(2000, { each: true }) texts!: string[];
}

@ApiTags('public')
@Controller('public')
export class TranslationPublicController {
  constructor(private readonly pub: TranslationPublicService) {}

  @Public() @Get('site-languages')
  siteLanguages() {
    return this.pub.siteLanguages();
  }
  /**
   * Whole-page translation: the website sends the visible texts of the English page; returns the
   * translations that exist (null = being translated) and queues the rest for the engine.
   */
  @Public() @SkipThrottle({ default: false }) @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @Post('t/:lang/strings') @HttpCode(200) @Header('Cache-Control', 'no-store')
  strings(@Param('lang') l: string, @Body() dto: StringsDto) {
    return this.pub.strings(l, dto.texts);
  }
  @Public() @Get('t/:lang/ui')
  ui(@Param('lang') l: string) {
    return this.pub.ui(l);
  }
  @Public() @Get('t/:lang/home')
  home(@Param('lang') l: string) {
    return this.pub.home(l);
  }
  @Public() @Get('t/:lang/section/:slug')
  section(@Param('lang') l: string, @Param('slug') slug: string, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number) {
    return this.pub.section(l, slug, Math.max(1, Math.min(page, 500)));
  }
  @Public() @Get('t/:lang/search')
  search(@Param('lang') l: string, @Query('q') q = '') {
    return this.pub.search(l, q.slice(0, 120));
  }
  @Public() @Get('t/:lang/article/:slug')
  article(@Param('lang') l: string, @Param('slug') slug: string) {
    return this.pub.article(l, slug.normalize('NFC'));
  }
  @Public() @Get('t/:lang/video/:slug')
  video(@Param('lang') l: string, @Param('slug') slug: string) {
    return this.pub.video(l, slug.normalize('NFC'));
  }
  @Public() @Get('t/:lang/page/:key')
  page(@Param('lang') l: string, @Param('key') key: string) {
    return this.pub.page(l, key);
  }
  @Public() @Get('subtitles/:id.vtt') @Header('Content-Type', 'text/vtt; charset=utf-8') @Header('Cache-Control', 'public, max-age=300')
  vtt(@Param('id', ParseUUIDPipe) id: string) {
    return this.pub.vtt(id);
  }
}
