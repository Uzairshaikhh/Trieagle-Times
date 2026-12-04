import { Module } from '@nestjs/common';
import { NewspapersController } from './newspapers.controller.js';
import { NewspapersService } from './newspapers.service.js';
import { IssuesService } from './issues.service.js';
import { PageDesignService } from './page-design.service.js';
import { TemplatesModule } from '../templates/templates.module.js';

@Module({ imports: [TemplatesModule], controllers: [NewspapersController], providers: [NewspapersService, IssuesService, PageDesignService], exports: [IssuesService, NewspapersService] })
export class NewspapersModule {}
