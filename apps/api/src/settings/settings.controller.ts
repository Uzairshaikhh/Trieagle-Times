import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { EditorialPolicyDto, SocialLinksDto, UpdateProfileDto, VerifyRegistrationDto } from './dto/settings.dto.js';
import { SettingsService } from './settings.service.js';

@ApiTags('settings')
@ApiBearerAuth()
@Controller('settings')
export class SettingsController {
  constructor(private readonly svc: SettingsService) {}

  @Get('publications') @RequirePermissions('settings.read')
  publications() {
    return this.svc.publications();
  }
  @Patch('publications/:id/profile') @RequirePermissions('settings.update_publication')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProfileDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.updateProfile(id, dto, u);
  }
  @Post('publications/:id/verify-registration') @RequirePermissions('settings.update_publication')
  verify(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VerifyRegistrationDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.verifyRegistration(id, dto.evidence, u);
  }
  @Get('editorial') @RequirePermissions('settings.read')
  editorial() {
    return this.svc.editorialPolicy();
  }
  @Get('social') @RequirePermissions('settings.read')
  social() {
    return this.svc.socialLinks();
  }
  @Put('social') @RequirePermissions('settings.update_system')
  setSocial(@Body() dto: SocialLinksDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setSocialLinks(dto, u);
  }
  @Put('editorial') @RequirePermissions('settings.update_system')
  setEditorial(@Body() dto: EditorialPolicyDto, @CurrentUser() u: AuthenticatedUser) {
    return this.svc.setEditorialPolicy(dto, u);
  }
}
