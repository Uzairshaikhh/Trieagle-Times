import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { AssistController } from './assist.controller.js';
import { AssistService } from './assist.service.js';
import { TranscriptsController } from './transcripts.controller.js';

@Module({ imports: [StorageModule], controllers: [AssistController, TranscriptsController], providers: [AssistService], exports: [AssistService] })
export class AssistModule {}
