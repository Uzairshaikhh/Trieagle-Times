import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { AdvertisingController } from './advertising.controller.js';
import { AdvertisersService } from './advertisers.service.js';
import { BookingsService } from './bookings.service.js';
import { InvoicesService } from './invoices.service.js';
import { ReportsService } from './reports.service.js';

@Module({ imports: [MediaModule], controllers: [AdvertisingController], providers: [AdvertisersService, BookingsService, InvoicesService, ReportsService] })
export class AdvertisingModule {}
