import { Module } from '@nestjs/common';
import { ReportersController } from './reporters.controller.js';
import { ReportersService } from './reporters.service.js';

@Module({ controllers: [ReportersController], providers: [ReportersService] })
export class ReportersModule {}
