import { Module } from '@nestjs/common';
import { TemplatesController } from './templates.controller.js';
import { TemplatesService } from './templates.service.js';
import { DesignLibraryService } from '../design-library/design-library.service.js';

@Module({ controllers: [TemplatesController], providers: [TemplatesService, DesignLibraryService], exports: [TemplatesService] })
export class TemplatesModule {}
