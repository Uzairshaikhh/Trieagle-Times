import { Module } from '@nestjs/common';
import { CareersController, PublicCareersController } from './careers.controller.js';
import { CareersService } from './careers.service.js';

@Module({ controllers: [CareersController, PublicCareersController], providers: [CareersService] })
export class CareersModule {}
