import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AssistService } from './assist.service.js';

class CheckDto {
  @IsOptional() @IsUUID() articleId?: string;
  @IsIn(['en', 'hi']) language!: 'en' | 'hi';
  @IsString() @MaxLength(400) headline!: string;
  @IsString() @MaxLength(100_000) text!: string;
}
class TranscriptionPolicyDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsString() @MaxLength(200) endpoint?: string;
  @IsOptional() @IsString() @MaxLength(80) model?: string;
}
class AiPolicyDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsIn(['ollama', 'openai']) api?: 'ollama' | 'openai';
  @IsOptional() @IsString() @MaxLength(200) endpoint?: string;
  @IsOptional() @IsString() @MaxLength(80) model?: string;
  @IsOptional() @IsString() @MaxLength(80) visionModel?: string;
  @IsOptional() @ValidateNested() @Type(() => TranscriptionPolicyDto) transcription?: TranscriptionPolicyDto;
}
class SummaryDto {
  @IsIn(['en', 'hi']) language!: 'en' | 'hi';
  @IsString() @MaxLength(100_000) text!: string;
  @IsOptional() @IsInt() @Min(1) @Max(4) sentences?: number;
}
class SeoDto {
  @IsIn(['en', 'hi']) language!: 'en' | 'hi';
  @IsString() @MaxLength(400) headline!: string;
  @IsString() @MaxLength(100_000) text!: string;
  @IsOptional() @IsString() @MaxLength(1000) summary?: string | null;
  @IsOptional() @IsString() @MaxLength(300) seoTitle?: string | null;
  @IsOptional() @IsString() @MaxLength(500) seoDescription?: string | null;
  @IsOptional() @IsString() @MaxLength(300) slug?: string | null;
  @IsOptional() @IsBoolean() hasImage?: boolean;
  @IsOptional() @IsString() @MaxLength(500) imageAlt?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(100) tagCount?: number;
}
class TranslateDto {
  @IsIn(['en', 'hi']) from!: 'en' | 'hi';
  @IsString() @MaxLength(400) headline!: string;
  @IsOptional() @IsString() @MaxLength(1000) summary?: string | null;
  @IsArray() @ArrayMaxSize(60) @IsString({ each: true }) @MaxLength(5000, { each: true }) paragraphs!: string[];
}
class CaptionDto {
  @IsUUID() mediaId!: string;
  @IsIn(['en', 'hi']) language!: 'en' | 'hi';
}

@ApiTags('assist')
@ApiBearerAuth()
@Controller()
export class AssistController {
  constructor(private readonly svc: AssistService) {}

  @Post('assist/check') @RequirePermissions('articles.read')
  check(@Body() dto: CheckDto) {
    return this.svc.check(dto);
  }
  @Post('assist/headlines') @RequirePermissions('articles.read')
  headlines(@Body() dto: CheckDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.headlines(dto, u);
  }
  @Post('assist/grammar') @RequirePermissions('articles.read')
  grammar(@Body() dto: CheckDto) {
    return this.svc.grammar(dto);
  }
  @Post('assist/summary') @RequirePermissions('articles.read')
  summary(@Body() dto: SummaryDto) {
    return this.svc.summary(dto);
  }
  @Post('assist/seo') @RequirePermissions('articles.read')
  seo(@Body() dto: SeoDto) {
    return this.svc.seo(dto);
  }
  @Post('assist/translate') @RequirePermissions('articles.create')
  translate(@Body() dto: TranslateDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.translate(dto, u);
  }
  @Post('assist/caption') @RequirePermissions('media.read')
  caption(@Body() dto: CaptionDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.caption(dto, u);
  }
  @Get('settings/ai') @RequirePermissions('articles.read')
  status() {
    return this.svc.status();
  }
  @Put('settings/ai') @RequirePermissions('settings.update_system')
  set(@Body() dto: AiPolicyDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setPolicy(dto, u);
  }
}
