import { Controller, DefaultValuePipe, Get, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import type { Language } from '@trieagle/database';
import { Public } from '../common/decorators/auth.decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { countEpaperDownload } from './analytics.service.js';
import { StorageService } from '../storage/storage.service.js';

const lang = (l: string): Language => {
  if (l !== 'en' && l !== 'hi') throw new NotFoundException();
  return l;
};

/**
 * Free public e-paper. ONLY archives whose issue the Super Admin approved and published
 * (status PUBLISHED) are listed or served — page images and PDFs included — so nothing
 * is reachable before approval, even by direct URL.
 */
@ApiTags('public')
@SkipThrottle()
@Controller('public')
export class EpaperController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  private async policy() {
    const s = await this.prisma.systemSetting.findUnique({ where: { key: 'epaper.policy' } });
    return { allowPdfDownload: (s?.value as { allowPdfDownload?: boolean } | null)?.allowPdfDownload ?? true };
  }

  private card(a: { id: string; issueDate: Date; periodEnd: Date | null; issueNumber: number; volumeNumber: number | null; pageCount: number; language: Language; edition: { slug: string; name: string }; publishedAt: Date | null }) {
    return { id: a.id, issueDate: a.issueDate.toISOString().slice(0, 10), periodEnd: a.periodEnd?.toISOString().slice(0, 10) ?? null, issueNumber: a.issueNumber, volumeNumber: a.volumeNumber, pageCount: a.pageCount, language: a.language, edition: a.edition, publishedAt: a.publishedAt, cover: `/api/v1/public/epaper-page/${a.id}/1/thumb`, path: `/${a.language}/epaper/${a.id}` };
  }

  @Public() @Get('epaper/:lang')
  async list(@Param('lang') l: string, @Query('edition') edition?: string, @Query('date') date?: string, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page = 1) {
    const language = lang(l);
    const p = Math.min(Math.max(1, page), 200);
    const where = {
      status: 'PUBLISHED' as const,
      language,
      ...(edition ? { edition: { slug: edition.slice(0, 60) } } : {}),
      // A date finds the issue that covers it (e.g. 9 December → the 1–15 December issue).
      ...(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? { issueDate: { lte: new Date(`${date}T00:00:00Z`) }, OR: [{ issueDate: new Date(`${date}T00:00:00Z`) }, { periodEnd: { gte: new Date(`${date}T00:00:00Z`) } }] } : {}),
    };
    const sel = { id: true, issueDate: true, periodEnd: true, issueNumber: true, volumeNumber: true, pageCount: true, language: true, publishedAt: true, edition: { select: { slug: true, name: true } } } as const;
    const [items, total, editions, latestRows] = await Promise.all([
      this.prisma.epaperArchive.findMany({ where, orderBy: [{ issueDate: 'desc' }, { issueNumber: 'desc' }], take: 24, skip: (p - 1) * 24, select: sel }),
      this.prisma.epaperArchive.count({ where }),
      this.prisma.edition.findMany({ where: { publication: { language }, epapers: { some: { status: 'PUBLISHED' } } }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { slug: true, name: true } }),
      this.prisma.epaperArchive.findMany({ where: { status: 'PUBLISHED', language }, orderBy: [{ issueDate: 'desc' }, { issueNumber: 'desc' }], distinct: ['editionId'], select: sel }),
    ]);
    return { items: items.map((a) => this.card(a)), total, page: p, pages: Math.max(1, Math.ceil(total / 24)), editions, latest: latestRows.map((a) => this.card(a)) };
  }

  @Public() @Get('epaper-issue/:id')
  async issue(@Param('id', ParseUUIDPipe) id: string) {
    const a = await this.prisma.epaperArchive.findFirst({
      where: { id, status: 'PUBLISHED' },
      include: { edition: { select: { slug: true, name: true } }, publication: { select: { name: true } }, pages: { orderBy: { pageNumber: 'asc' }, include: { image: { select: { widthPx: true, heightPx: true } } } } },
    });
    if (!a) throw new NotFoundException();
    void this.prisma.epaperArchive.update({ where: { id }, data: { viewCount: { increment: 1 } } }).catch(() => undefined);
    const { allowPdfDownload } = await this.policy();
    const other = await this.prisma.epaperArchive.findMany({ where: { status: 'PUBLISHED', editionId: a.editionId, id: { not: a.id } }, orderBy: { issueDate: 'desc' }, take: 8, select: { id: true, issueDate: true, periodEnd: true, issueNumber: true } });
    return {
      ...this.card(a),
      publication: a.publication.name,
      pages: a.pages.map((pg) => ({ pageNumber: pg.pageNumber, image: `/api/v1/public/epaper-page/${a.id}/${pg.pageNumber}/full`, thumb: `/api/v1/public/epaper-page/${a.id}/${pg.pageNumber}/thumb`, width: pg.image?.widthPx ?? null, height: pg.image?.heightPx ?? null })),
      pdf: allowPdfDownload && a.pdfMediaId ? `/api/v1/public/epaper-pdf/${a.id}` : null,
      previous: other.map((o) => ({ id: o.id, issueDate: o.issueDate.toISOString().slice(0, 10), periodEnd: o.periodEnd?.toISOString().slice(0, 10) ?? null, issueNumber: o.issueNumber })),
    };
  }

  /** Accessible text alternative of each page (the original page images are unchanged). */
  @Public() @Get('epaper-text/:id')
  async text(@Param('id', ParseUUIDPipe) id: string) {
    const a = await this.prisma.epaperArchive.findFirst({ where: { id, status: 'PUBLISHED' }, select: { id: true, language: true, pages: { orderBy: { pageNumber: 'asc' }, select: { pageNumber: true, textContent: true } } } });
    if (!a) throw new NotFoundException();
    return { id: a.id, language: a.language, pages: a.pages.map((p) => ({ pageNumber: p.pageNumber, text: p.textContent ?? '' })) };
  }

  @Public() @Get('epaper-page/:id/:n/:size')
  async pageImage(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Param('size') size: string, @Res({ passthrough: true }) res: Response) {
    if (size !== 'full' && size !== 'thumb') throw new NotFoundException();
    const pg = await this.prisma.epaperPage.findFirst({ where: { archiveId: id, pageNumber: n, archive: { status: 'PUBLISHED' } }, include: { image: true, thumb: true } });
    const m = size === 'full' ? pg?.image : pg?.thumb;
    if (!m) throw new NotFoundException();
    res.setHeader('Content-Type', m.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(await this.storage.get('media', m.storageKey));
  }

  @Public() @Get('epaper-pdf/:id')
  async pdf(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const a = await this.prisma.epaperArchive.findFirst({ where: { id, status: 'PUBLISHED' }, include: { pdf: true, edition: true } });
    if (!a?.pdf || !(await this.policy()).allowPdfDownload) throw new NotFoundException();
    await this.prisma.epaperArchive.update({ where: { id }, data: { downloadCount: { increment: 1 } } });
    await countEpaperDownload(this.prisma, id, a.language);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="trieagle-times-${a.edition.slug}-${a.issueDate.toISOString().slice(0, 10)}${a.periodEnd && +a.periodEnd !== +a.issueDate ? `_to_${a.periodEnd.toISOString().slice(0, 10)}` : ''}.pdf"`);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return new StreamableFile(await this.storage.get('media', a.pdf.storageKey));
  }
}
