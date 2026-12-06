import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { CurrentUser, RequireAnyPermission, RequirePermissions } from '../common/decorators/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AdvertisersService } from './advertisers.service.js';
import { BookingsService } from './bookings.service.js';
import { InvoicesService } from './invoices.service.js';
import { ReportsService, type Basis, type GroupBy } from './reports.service.js';
import { istToday } from '../public-site/analytics.service.js';
import {
  AdvertiserDto,
  AdvertiserQueryDto,
  BookingQueryDto,
  BookingStatusDto,
  CreateBookingDto,
  CreateInvoiceDto,
  CreativeReviewDto,
  InvoiceQueryDto,
  PaymentDto,
  RateCardDto,
  SupplierSettingsDto,
  UpdateAdvertiserDto,
  UpdateBookingDto,
  UpdateRateCardDto,
  VoidInvoiceDto,
} from './dto/advertising.dto.js';

const CREATIVE_LIMIT = Number(process.env.MEDIA_MAX_UPLOAD_MB ?? 40) * 1024 * 1024;

@ApiTags('advertising')
@ApiBearerAuth()
@Controller()
export class AdvertisingController {
  constructor(
    private readonly advertisers: AdvertisersService,
    private readonly bookings: BookingsService,
    private readonly invoices: InvoicesService,
    private readonly reports: ReportsService,
  ) {}

  // Advertisers
  @Get('advertisers') @RequirePermissions('advertisers.read')
  listAdvertisers(@Query() q: AdvertiserQueryDto) {
    return this.advertisers.list(q);
  }
  @Get('advertisers/:id') @RequirePermissions('advertisers.read')
  getAdvertiser(@Param('id', ParseUUIDPipe) id: string) {
    return this.advertisers.get(id);
  }
  @Post('advertisers') @RequirePermissions('advertisers.create')
  createAdvertiser(@Body() dto: AdvertiserDto, @CurrentUser() u: AuthenticatedUser) {
    return this.advertisers.create(dto, u);
  }
  @Patch('advertisers/:id') @RequirePermissions('advertisers.update')
  updateAdvertiser(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAdvertiserDto, @CurrentUser() u: AuthenticatedUser) {
    return this.advertisers.update(id, dto, u);
  }
  @Delete('advertisers/:id') @HttpCode(204) @RequirePermissions('advertisers.delete')
  deleteAdvertiser(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.advertisers.remove(id, u);
  }

  // Rate cards
  @Get('ad-rate-cards') @RequireAnyPermission('ad_bookings.read', 'advertisers.read')
  rateCards(@Query('all') all?: string) {
    return this.advertisers.rateCards(all === 'true');
  }
  @Post('ad-rate-cards') @RequirePermissions('ad_bookings.update')
  createRateCard(@Body() dto: RateCardDto, @CurrentUser() u: AuthenticatedUser) {
    return this.advertisers.createRateCard(dto, u);
  }
  @Patch('ad-rate-cards/:id') @RequirePermissions('ad_bookings.update')
  updateRateCard(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRateCardDto, @CurrentUser() u: AuthenticatedUser) {
    return this.advertisers.updateRateCard(id, dto, u);
  }

  // Bookings
  @Get('ad-bookings') @RequirePermissions('ad_bookings.read')
  listBookings(@Query() q: BookingQueryDto) {
    return this.bookings.list(q);
  }
  @Get('ad-bookings/:id') @RequirePermissions('ad_bookings.read')
  getBooking(@Param('id', ParseUUIDPipe) id: string) {
    return this.bookings.get(id);
  }
  @Post('ad-bookings') @RequirePermissions('ad_bookings.create')
  createBooking(@Body() dto: CreateBookingDto, @CurrentUser() u: AuthenticatedUser) {
    return this.bookings.create(dto, u);
  }
  @Patch('ad-bookings/:id') @RequirePermissions('ad_bookings.update')
  updateBooking(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBookingDto, @CurrentUser() u: AuthenticatedUser) {
    return this.bookings.update(id, dto, u);
  }
  @Post('ad-bookings/:id/status') @HttpCode(200) @RequireAnyPermission('ad_bookings.update', 'ad_bookings.cancel')
  bookingStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: BookingStatusDto, @CurrentUser() u: AuthenticatedUser) {
    return this.bookings.setStatus(id, dto, u);
  }
  @Post('ad-bookings/:id/creatives') @RequirePermissions('ad_bookings.update')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: CREATIVE_LIMIT, files: 1 } }))
  uploadCreative(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthenticatedUser) {
    return this.bookings.uploadCreative(id, file, u);
  }
  @Post('ad-creatives/:id/review') @HttpCode(200) @RequirePermissions('ad_bookings.approve_creative')
  reviewCreative(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreativeReviewDto, @CurrentUser() u: AuthenticatedUser) {
    return this.bookings.reviewCreative(id, dto, u);
  }
  @Get('ad-creatives/:id/original') @RequirePermissions('ad_bookings.read')
  async creativeOriginal(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser, @Res({ passthrough: true }) res: Response) {
    const { stream, media } = await this.bookings.creativeOriginal(id, u);
    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(stream, { disposition: `attachment; filename="creative-${id.slice(0, 8)}.${media.mimeType.split('/')[1]}"` });
  }

  // Invoices
  @Get('ad-invoices') @RequirePermissions('ad_invoices.read')
  listInvoices(@Query() q: InvoiceQueryDto) {
    return this.invoices.list(q);
  }
  @Get('ad-invoices/:id') @RequirePermissions('ad_invoices.read')
  getInvoice(@Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.get(id);
  }
  @Post('ad-invoices') @RequirePermissions('ad_invoices.create')
  createInvoice(@Body() dto: CreateInvoiceDto, @CurrentUser() u: AuthenticatedUser) {
    return this.invoices.create(dto, u);
  }
  @Post('ad-invoices/:id/issue') @HttpCode(200) @RequirePermissions('ad_invoices.create')
  issue(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.invoices.issue(id, u);
  }
  @Delete('ad-invoices/:id') @HttpCode(204) @RequirePermissions('ad_invoices.update')
  deleteDraft(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthenticatedUser) {
    return this.invoices.removeDraft(id, u);
  }
  @Post('ad-invoices/:id/payments') @RequirePermissions('ad_invoices.record_payment')
  pay(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PaymentDto, @CurrentUser() u: AuthenticatedUser) {
    return this.invoices.recordPayment(id, dto, u);
  }
  @Post('ad-invoices/:id/void') @HttpCode(200) @RequirePermissions('ad_invoices.void')
  voidInvoice(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidInvoiceDto, @CurrentUser() u: AuthenticatedUser) {
    return this.invoices.void(id, dto.reason, u);
  }
  @Get('ad-payments/:id/receipt') @RequirePermissions('ad_invoices.read')
  receipt(@Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.receipt(id);
  }

  // Reports
  @Get('ad-reports/revenue') @RequirePermissions('ad_invoices.read')
  async revenue(
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('basis') basis: Basis = 'invoiced',
    @Query('groupBy') groupBy: GroupBy = 'advertiser',
    @Query('format') format?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const t = to ? new Date(to) : istToday(); // ad views and clicks are counted per India day
    const f = from ? new Date(from) : new Date(t.getTime() - 30 * 86_400_000);
    if (!['booked', 'invoiced', 'received'].includes(basis) || !['advertiser', 'edition', 'publication', 'month'].includes(groupBy) || isNaN(+f) || isNaN(+t))
      return res!.status(400).json({ statusCode: 400, message: 'Invalid report parameters' });
    const r = await this.reports.revenue(f, t, basis, groupBy);
    if (format !== 'csv') return r;
    res!.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res!.setHeader('Content-Disposition', `attachment; filename="revenue-${basis}-${groupBy}-${r.from}-to-${r.to}.csv"`);
    return '﻿' + this.reports.toCsv(['Group', 'Count', 'Taxable (INR)', 'GST (INR)', 'Total (INR)'], [...r.rows.map((x) => [x.label, x.count, x.taxable, x.tax, x.total]), ['TOTAL', '', r.totals.taxable, r.totals.tax, r.totals.total]]);
  }
  @Get('ad-reports/outstanding') @RequirePermissions('ad_invoices.read')
  outstanding() {
    return this.reports.outstanding();
  }

  // Billing identity
  @Get('billing/supplier') @RequireAnyPermission('ad_invoices.read', 'settings.read')
  supplier() {
    return this.advertisers.supplier();
  }
  @Put('billing/supplier') @RequirePermissions('settings.update_system')
  @Header('Cache-Control', 'no-store')
  setSupplier(@Body() dto: SupplierSettingsDto, @CurrentUser() u: AuthenticatedUser) {
    return this.advertisers.setSupplier(dto, u);
  }
}
