import { Module } from '@nestjs/common';
import { FilesController, MediaController } from './media.controller.js';
import { MediaService } from './media.service.js';

@Module({ controllers: [MediaController, FilesController], providers: [MediaService], exports: [MediaService] })
export class MediaModule {}
