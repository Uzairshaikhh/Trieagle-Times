import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { MediaModule } from '../media/media.module.js';
import { ArticlesController } from './articles.controller.js';
import { ArticlesService } from './articles.service.js';

@Module({ imports: [MediaModule, StorageModule], controllers: [ArticlesController], providers: [ArticlesService], exports: [ArticlesService] })
export class ArticlesModule {}
