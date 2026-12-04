import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { VideoUploadsService } from './video-uploads.service.js';
import { VideosController } from './videos.controller.js';
import { VideosService } from './videos.service.js';

@Module({ imports: [StorageModule], controllers: [VideosController], providers: [VideosService, VideoUploadsService], exports: [VideosService] })
export class VideosModule {}
