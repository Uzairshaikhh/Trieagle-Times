import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { ComplianceService } from './compliance.service.js';

class RuleReviewDto {
  @IsIn(['VERIFIED', 'PENDING_LEGAL_REVIEW']) status!: 'VERIFIED' | 'PENDING_LEGAL_REVIEW';
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @MaxLength(500) legalReference?: string;
  @IsString() @MaxLength(1000) note!: string;
}
class OverrideDto {
  @IsString() @MaxLength(80) ruleKey!: string;
  @IsString() @MaxLength(2000) justification!: string;
}
class GrievanceUpdateDto {
  @IsOptional() @IsIn(['ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED']) status?: 'ACKNOWLEDGED' | 'IN_PROGRESS' | 'RESOLVED' | 'REJECTED';
  @IsOptional() @IsString() @MaxLength(5000) response?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() assignedToId?: string | null;
}

@ApiTags('compliance')
@ApiBearerAuth()
@Controller()
export class ComplianceController {
  constructor(private readonly svc: ComplianceService) {}

  @Get('compliance/rules') @RequirePermissions('compliance.read')
  rules() {
    return this.svc.rules();
  }
  @Put('compliance/rules/:id/review') @RequirePermissions('compliance.manage_rules')
  review(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RuleReviewDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.reviewRule(id, dto, u);
  }
  @Post('compliance/issues/:id/run') @RequirePermissions('compliance.run', 'issues.read')
  runIssue(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.runIssue(id, u);
  }
  @Post('compliance/articles/:id/run') @RequirePermissions('compliance.run', 'articles.read')
  runArticle(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.runArticle(id, u);
  }
  @Get('compliance/reports') @RequirePermissions('compliance.read')
  reports(@Query('subject') subject?: string, @Query('subjectId') subjectId?: string) {
    return this.svc.reports({ subject, subjectId });
  }
  @Get('compliance/reports/:id') @RequirePermissions('compliance.read')
  report(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.report(id);
  }
  @Post('compliance/reports/:id/overrides') @RequirePermissions('compliance.override')
  override(@Param('id', ParseUUIDPipe) id: string, @Body() dto: OverrideDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.override(id, dto.ruleKey, dto.justification, u);
  }
  @Get('grievances') @RequirePermissions('grievances.read')
  grievances(@Query('status') status?: string) {
    return this.svc.grievances(status);
  }
  @Patch('grievances/:id') @RequirePermissions('grievances.respond')
  updateGrievance(@Param('id', ParseUUIDPipe) id: string, @Body() dto: GrievanceUpdateDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.updateGrievance(id, dto, u);
  }
}
