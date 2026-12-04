import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { ReportsService } from '../advertising/reports.service.js';
import { PublicContentService } from '../public-site/public-content.service.js';
import { AnalyticsService } from '../public-site/analytics.service.js';
import { EpaperController } from '../public-site/epaper.controller.js';
import { PublicSiteController } from '../public-site/public-site.controller.js';
import { SiteCmsController } from './site-cms.controller.js';
import { SiteCmsService } from './site-cms.service.js';

/** Public website API + the CMS that curates it (shared cache lives in PublicContentService). */
@Module({
  imports: [MediaModule],
  controllers: [PublicSiteController, EpaperController, SiteCmsController],
  providers: [PublicContentService, AnalyticsService, SiteCmsService, ReportsService],
  exports: [PublicContentService],
})
export class SiteModule {}
