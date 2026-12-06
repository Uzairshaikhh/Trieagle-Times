import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService, type BucketKind } from '../storage/storage.service.js';
import { VirusScanService } from './virus-scan.service.js';

const EVERY_MS = 5 * 60_000;

/**
 * Background virus sweep: scans files that could not be scanned on upload (large videos, or the
 * scanner was briefly unavailable). Malware found later is quarantined: the file is deleted from
 * storage and the record marked INFECTED, so nothing can serve or print it.
 */
@Injectable()
export class VirusSweepService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('VirusSweep');
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly scanner: VirusScanService,
  ) {}

  onModuleInit() {
    if (!this.scanner.enabled || process.env['NODE_ENV'] === 'test') return;
    this.timer = setInterval(() => void this.sweep(), EVERY_MS);
    setTimeout(() => void this.sweep(), 60_000).unref();
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private kindOf(bucket: string): BucketKind | null {
    for (const k of ['media', 'print', 'private'] as const) if (bucket === k || bucket === this.storage.bucketName(k)) return k;
    return null;
  }

  /** Scans up to `limit` unscanned files. Returns what it did (used by tests and the admin). */
  async sweep(limit = 20) {
    if (this.running || !this.scanner.enabled) return { scanned: 0, infected: 0 };
    this.running = true;
    let scanned = 0;
    let infected = 0;
    try {
      const rows = await this.prisma.media.findMany({ where: { scanStatus: { in: ['NOT_SCANNED', 'PENDING'] }, createdAt: { lt: new Date(Date.now() - 30_000) } }, orderBy: { createdAt: 'asc' }, take: limit, select: { id: true, bucket: true, storageKey: true } });
      for (const m of rows) {
        const kind = this.kindOf(m.bucket);
        if (!kind) continue;
        const stream = await this.storage.get(kind, m.storageKey).catch(() => null);
        if (!stream) continue;
        const v = await this.scanner.scan(stream, 20 * 60_000);
        if (v.status === 'NOT_SCANNED') break; // scanner down: try again next round
        scanned++;
        if (v.status === 'CLEAN') {
          await this.prisma.media.update({ where: { id: m.id }, data: { scanStatus: 'CLEAN' } });
          continue;
        }
        infected++;
        await this.storage.delete(kind, m.storageKey);
        await this.prisma.media.update({ where: { id: m.id }, data: { scanStatus: 'INFECTED' } });
        await this.prisma.auditLog.create({ data: { action: 'media.infected.quarantined', entityType: 'Media', entityId: m.id, metadata: { signature: v.signature } } }).catch(() => undefined);
        this.log.warn(`Quarantined ${m.id}: ${v.signature}`);
      }
    } finally {
      this.running = false;
    }
    return { scanned, infected };
  }
}
