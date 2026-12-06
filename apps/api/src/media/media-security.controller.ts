import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../common/decorators/auth.decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { VirusScanService } from '../common/virus-scan.service.js';
import { VirusSweepService } from '../common/virus-sweep.service.js';

/** Virus scanning status and an on-demand sweep (Super Admin). */
@ApiTags('media')
@ApiBearerAuth()
@Controller('media-security')
export class MediaSecurityController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scanner: VirusScanService,
    private readonly sweep: VirusSweepService,
  ) {}

  @Get('status') @RequirePermissions('settings.update_system')
  async status() {
    const counts = await this.prisma.media.groupBy({ by: ['scanStatus'], _count: { _all: true } });
    const probe = this.scanner.enabled ? await this.scanner.scan(Buffer.from('trieagle scanner probe')) : null;
    return { enabled: this.scanner.enabled, reachable: probe?.status === 'CLEAN', counts: Object.fromEntries(counts.map((c) => [c.scanStatus, c._count._all])) };
  }

  @Post('sweep') @HttpCode(200) @RequirePermissions('settings.update_system')
  run() {
    return this.sweep.sweep(200);
  }
}
