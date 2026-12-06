import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { ArticlesModule } from '../articles/articles.module.js';
import { AssistController } from './assist.controller.js';
import { AssistService } from './assist.service.js';
import { ExpandController } from './expand.controller.js';
import { ExpandService } from './expand.service.js';
import { TranscriptsController } from './transcripts.controller.js';

@Module({ imports: [StorageModule, ArticlesModule], controllers: [AssistController, TranscriptsController, ExpandController], providers: [AssistService, ExpandService], exports: [AssistService] })
export class AssistModule {}
