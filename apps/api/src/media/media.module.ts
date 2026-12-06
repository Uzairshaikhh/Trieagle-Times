import { Module } from '@nestjs/common';
import { FilesController, MediaController } from './media.controller.js';
import { MediaService } from './media.service.js';
import { MediaSecurityController } from './media-security.controller.js';

@Module({ controllers: [MediaController, FilesController, MediaSecurityController], providers: [MediaService], exports: [MediaService] })
export class MediaModule {}
