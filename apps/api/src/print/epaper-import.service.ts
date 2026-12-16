import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { periodProblem } from '@trieagle/shared';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';

/** Hindi set in old non-Unicode fonts: its text layer is not real text (not used for search). */
const LEGACY_FONT = /^(?:[A-Z]{6}\+)?(4C|Kruti|Chanakya|DV-?TT|DVB-?TT|Shusha|Walkman|Agra|APS-|Shree-|Krishna|Devlys|Aman|Akruti|Marathi-|Sanskrit-?99|Vakil)/i;
const MAX_PAGES = 64;

export interface ImportEpaperInput {
  editionId: string;
  issueDate: string;
  periodEnd?: string | null;
  issueNumber: number;
  volumeNumber?: number | null;
}

/**
 * An old issue (made outside the system) uploaded as a PDF into the e-paper archive: page
 * images (1800 px and thumbnails, same as issues made here) rendered from the PDF on the server,
 * the PDF itself for download, and each page's text for the archive search. It appears in the
 * English or Hindi e-paper (by the edition's publication) with its own dates and number.
 */
@Injectable()
export class EpaperImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async importPdf(file: { buffer: Buffer; originalname: string } | undefined, dto: ImportEpaperInput, u: AuthenticatedUser) {
    if (!file?.buffer?.length) throw new BadRequestException({ message: 'Choose the PDF of the old issue', code: 'NO_FILE' });
    if (file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new BadRequestException({ message: 'The file is not a PDF', code: 'NOT_PDF' });
    const edition = await this.prisma.edition.findUnique({ where: { id: dto.editionId }, include: { publication: true } });
    if (!edition) throw new NotFoundException({ message: 'Edition not found', code: 'EDITION_NOT_FOUND' });
    const issueDate = new Date(`${dto.issueDate}T00:00:00Z`);
    if (isNaN(+issueDate)) throw new BadRequestException({ message: 'Invalid first date', code: 'INVALID_DATE' });
    if (dto.periodEnd) {
      const bad = periodProblem(dto.issueDate, dto.periodEnd);
      if (bad) throw new BadRequestException({ message: bad, code: 'INVALID_PERIOD' });
    }
    if (!Number.isInteger(dto.issueNumber) || dto.issueNumber < 1) throw new BadRequestException({ message: 'Issue number must be 1 or more', code: 'INVALID_NUMBER' });
    if (await this.prisma.epaperArchive.findUnique({ where: { editionId_issueNumber: { editionId: edition.id, issueNumber: dto.issueNumber } } }))
      throw new ConflictException({ message: `The e-paper already has issue No. ${dto.issueNumber} of ${edition.name}. Delete that one first, or use another number.`, code: 'DUPLICATE_ISSUE_NUMBER' });

    const rendered = await this.render(file.buffer);
    const base = `epaper/import/${edition.slug}-${dto.issueDate}-no${dto.issueNumber}-${Date.now()}`;
    const store = async (buf: Buffer, key: string, mime: string, kind: 'IMAGE' | 'PDF', w?: number, h?: number) => {
      await this.storage.put('media', key, buf, mime);
      const m = await this.prisma.media.create({ data: { kind, scope: 'PRINT', bucket: 'media', storageKey: key, originalName: key.split('/').pop(), mimeType: mime, sizeBytes: BigInt(buf.length), checksumSha256: createHash('sha256').update(buf).digest('hex'), widthPx: w ?? null, heightPx: h ?? null, isPrivate: true, scanStatus: 'CLEAN', uploadedById: u.id } });
      return m.id;
    };
    const pages: { pageNumber: number; imageMediaId: string; thumbMediaId: string; textContent: string | null }[] = [];
    for (const p of rendered) {
      const full = await sharp(p.png).resize({ width: 1800, withoutEnlargement: false }).flatten({ background: '#ffffff' }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
      const thumb = await sharp(p.png).resize({ width: 360 }).flatten({ background: '#ffffff' }).webp({ quality: 75 }).toBuffer({ resolveWithObject: true });
      pages.push({
        pageNumber: p.pageNumber,
        imageMediaId: await store(full.data, `${base}/page-${p.pageNumber}.webp`, 'image/webp', 'IMAGE', full.info.width, full.info.height),
        thumbMediaId: await store(thumb.data, `${base}/page-${p.pageNumber}-thumb.webp`, 'image/webp', 'IMAGE', thumb.info.width, thumb.info.height),
        textContent: p.text,
      });
    }
    const pdfMediaId = await store(file.buffer, `${base}/${edition.slug}-${dto.issueDate}${dto.periodEnd ? `_to_${dto.periodEnd}` : ''}.pdf`, 'application/pdf', 'PDF');
    const archive = await this.prisma.$transaction(async (tx) => {
      const a = await tx.epaperArchive.create({
        data: {
          newspaperId: null,
          publicationId: edition.publicationId,
          editionId: edition.id,
          language: edition.publication.language,
          frequency: edition.publication.frequency,
          issueDate,
          periodEnd: dto.periodEnd ? new Date(`${dto.periodEnd}T00:00:00Z`) : null,
          issueNumber: dto.issueNumber,
          volumeNumber: dto.volumeNumber ?? null,
          pageCount: pages.length,
          pdfMediaId,
          coverMediaId: pages[0]!.thumbMediaId,
          status: 'PUBLISHED',
          publishedAt: new Date(),
          publishedById: u.id,
        },
      });
      await tx.epaperPage.createMany({ data: pages.map((p) => ({ ...p, archiveId: a.id })) });
      return a;
    });
    await this.audit.log({ action: 'epaper.import', actorId: u.id, entityType: 'EpaperArchive', entityId: archive.id, metadata: { edition: edition.name, issueNumber: dto.issueNumber, pages: pages.length, file: file.originalname } });
    return { id: archive.id, language: archive.language, pageCount: pages.length, searchableText: pages.some((p) => p.textContent), path: `/${archive.language}/epaper/${archive.id}` };
  }

  /** Each page of the PDF as a PNG (1800 px wide) and its text (null when it is old non-Unicode Hindi). */
  private async render(buf: Buffer) {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    // pdf.js 6 never evaluates code from the file; fonts are read, not installed.
    const task = pdfjs.getDocument({ data: new Uint8Array(buf), disableFontFace: true, useSystemFonts: false, stopAtErrors: false });
    let doc;
    try {
      doc = await task.promise;
    } catch {
      await task.destroy();
      throw new BadRequestException({ message: 'The PDF could not be read (damaged or password-protected)', code: 'BAD_PDF' });
    }
    try {
      if (doc.numPages > MAX_PAGES) throw new BadRequestException({ message: `The PDF has ${doc.numPages} pages; at most ${MAX_PAGES} are allowed`, code: 'TOO_MANY_PAGES' });
      const out: { pageNumber: number; png: Buffer; text: string | null }[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const vp = page.getViewport({ scale: 1 });
        await page.getOperatorList(); // loads the fonts, so their real names can be read
        const tc = await page.getTextContent();
        const fontName = (k: string) => {
          try {
            return String((page.commonObjs.get(k) as { name?: string } | undefined)?.name ?? k);
          } catch {
            return k;
          }
        };
        const items = tc.items as { str: string; fontName: string; hasEOL?: boolean }[];
        // Old non-Unicode Hindi: a legacy font name, or the typical garbled Latin-1 characters.
        const legacy = items.some((i) => i.str?.trim() && (LEGACY_FONT.test(fontName(i.fontName)) || (!/[ऀ-ॿ]/.test(i.str) && /[¸´¶µ]/.test(i.str) && /[ -ÿ]{2,}/.test(i.str))));
        const text = legacy ? null : items.map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 60_000) || null;
        const v2 = page.getViewport({ scale: 1800 / vp.width });
        const cf = (doc as unknown as { canvasFactory: { create(w: number, h: number): { canvas: { toBuffer(t: string): Buffer }; context: unknown } } }).canvasFactory;
        const { canvas, context } = cf.create(Math.round(v2.width), Math.round(v2.height));
        await page.render({ canvasContext: context as never, viewport: v2, canvas: canvas as never }).promise;
        out.push({ pageNumber: n, png: canvas.toBuffer('image/png'), text });
        page.cleanup();
      }
      if (!out.length) throw new BadRequestException({ message: 'The PDF has no pages', code: 'NO_PAGES' });
      return out;
    } finally {
      await task.destroy();
    }
  }

  /** Removes an uploaded old issue from the e-paper (its page images and PDF stay in storage records). */
  async remove(id: string, u: AuthenticatedUser) {
    const a = await this.prisma.epaperArchive.findUnique({ where: { id } });
    if (!a) throw new NotFoundException();
    if (a.newspaperId) throw new ConflictException({ message: 'This e-paper belongs to an issue made in the system; archive or delete that issue instead.', code: 'NOT_IMPORTED' });
    await this.prisma.epaperArchive.delete({ where: { id } });
    await this.audit.log({ action: 'epaper.import.delete', actorId: u.id, entityType: 'EpaperArchive', entityId: id, metadata: { issueNumber: a.issueNumber } });
    return { ok: true };
  }
}
