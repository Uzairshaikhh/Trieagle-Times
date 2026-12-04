import { Module } from '@nestjs/common';
import { ArticlesModule } from '../articles/articles.module.js';
import { SiteModule } from '../site-cms/site-cms.module.js';
import { TranslationController, TranslationPublicController } from './translation.controller.js';
import { TranslationPublicService } from './translation-public.service.js';
import { TranslationService } from './translation.service.js';

@Module({ imports: [ArticlesModule, SiteModule], controllers: [TranslationController, TranslationPublicController], providers: [TranslationService, TranslationPublicService], exports: [TranslationPublicService] })
export class TranslationModule {}
