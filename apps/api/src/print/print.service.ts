import { periodLabel } from '@trieagle/shared';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Prisma } from '@trieagle/database';
import { inspectPdf, renderPageImages, renderPrintPdf, type PreflightItem } from '@trieagle/pdf-engine';
import sharp from 'sharp';
import { ENV, type Env } from '../config/env.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { NewspapersService } from '../newspapers/newspapers.service.js';
import { IssuesService } from '../newspapers/issues.service.js';

/** '2026-12-01_to_2026-12-15' for a range, '2026-12-01' for a single day (file names). */
const fileDates = (a: Date, b: Date | null) => (b && +b !== +a ? `${a.toISOString().slice(0, 10)}_to_${b.toISOString().slice(0, 10)}` : a.toISOString().slice(0, 10));

export type PrintMode = 'proof' | 'print' | 'epaper';
interface TokenPayload {
  i: string;
  m: PrintMode;
  c: boolean;
  v: number;
  exp: number;
}
const SLUG_MM = 10;
const TOKEN_TTL_S = 15 * 60;

/** One render at a time per API process (Chromium is memory-hungry). */
let chain: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

@Injectable()
export class PrintService {
  private readonly key: Buffer;
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly papers: NewspapersService,
    private readonly issues: IssuesService,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.key = createHmac('sha256', Buffer.from(env.FIELD_ENCRYPTION_KEY, 'base64')).update('tt-print-render-v1').digest();
  }

  // ── Render tokens (the print route is opened by the renderer, not by people) ──
  sign(p: Omit<TokenPayload, 'exp'>): string {
    const body = Buffer.from(JSON.stringify({ ...p, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_S })).toString('base64url');
    return `${body}.${createHmac('sha256', this.key).update(body).digest('base64url')}`;
  }
  verify(token: string, issueId: string): TokenPayload {
    const [body, sig] = String(token).split('.');
    const expected = body ? createHmac('sha256', this.key).update(body).digest('base64url') : '';
    if (!body || !sig || sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) throw new ForbiddenException({ message: 'Invalid render token', code: 'BAD_TOKEN' });
    const p = JSON.parse(Buffer.from(body, 'base64url').toString()) as TokenPayload;
    if (p.i !== issueId || p.exp < Date.now() / 1000) throw new ForbiddenException({ message: 'Render token expired', code: 'BAD_TOKEN' });
    return p;
  }

  /** Everything the print route needs, with full-resolution print renditions. */
  async printData(issueId: string, token: string) {
    const t = this.verify(token, issueId);
    const n = await this.prisma.newspaper.findUnique({ where: { id: issueId }, include: { edition: true, publication: true } });
    if (!n) throw new NotFoundException();
    const pages = [];
    for (let i = 1; i <= n.pageCount; i++) pages.push(await this.papers.page(issueId, i, 'print'));
    return { mode: t.m, cropMarks: t.c, slugMm: t.c ? SLUG_MM : 0, minPpi: this.env.PRINT_MIN_PPI, issue: { id: n.id, edition: n.edition.name, publication: n.publication.name, language: n.language, issueNumber: n.issueNumber, issueDate: n.issueDate, periodEnd: n.periodEnd, version: n.currentVersion }, pages };
  }

  private async render(issueId: string, mode: PrintMode, cropMarks: boolean) {
    const n = await this.prisma.newspaper.findUnique({ where: { id: issueId }, include: { edition: true } });
    if (!n) throw new NotFoundException();
    const first = await this.prisma.newspaperPage.findFirst({ where: { newspaperId: issueId }, orderBy: { pageNumber: 'asc' } });
    if (!first) throw new BadRequestException({ message: 'The issue has no pages', code: 'NO_PAGES' });
    const token = this.sign({ i: issueId, m: mode, c: cropMarks, v: n.currentVersion });
    const url = `${this.env.ADMIN_INTERNAL_URL.replace(/\/$/, '')}/print/${issueId}?token=${encodeURIComponent(token)}`;
    const title = `${n.edition.name} — No. ${n.issueNumber} — ${periodLabel(n.issueDate, n.periodEnd, 'en')}${mode === 'proof' ? ' — PROOF' : ''}`;
    const result = await exclusive(() =>
      renderPrintPdf({ url, title, subject: `Trieagle Times issue (version ${n.currentVersion})`, expectedPages: n.pageCount, geometry: { trimWidthMm: first.widthMm, trimHeightMm: first.heightMm, bleedMm: first.bleedMm, slugMm: cropMarks ? SLUG_MM : 0 } }),
    );
    return { n, result };
  }

  /** Full preflight: in-page checks (layout engine, images, fonts) + issue checks + PDF facts. */
  async preflight(issueId: string, u: AuthenticatedUser, stage: 'complete' | 'compliance' = 'compliance') {
    const { n, result } = await this.render(issueId, 'proof', true).catch((e: Error) => {
      throw new ConflictException({ message: `Preflight could not render the issue: ${e.message}`, code: 'RENDER_FAILED' });
    });
    const facts = await inspectPdf(result.pdf);
    const items: PreflightItem[] = [...result.preflight.items];
    for (const c of await this.issues.checks(issueId, stage)) items.push({ level: c.level, code: c.code, message: c.message, ...(c.page ? { page: c.page } : {}) });
    if (!facts.allFontsEmbedded) items.push({ level: 'error', code: 'FONTS_NOT_EMBEDDED', message: 'Fonts are not embedded in the PDF.' });
    if (facts.trimBoxes.some((b) => !b) || facts.bleedBoxes.some((b) => !b)) items.push({ level: 'error', code: 'PRINT_BOXES', message: 'TrimBox/BleedBox missing in the PDF.' });
    items.push({ level: 'info', code: 'COLOUR_RGB', message: 'Output is an RGB PDF with TrimBox/BleedBox and embedded fonts. Conversion to the printer’s CMYK profile (PDF/X) is done with the printer’s ICC profile, which has not been supplied yet; this file is not described as PDF/X.' });
    items.push({ level: 'info', code: 'PDF_FACTS', message: `${facts.pages} pages, ${(result.pageSizesPt[0]!.width / (72 / 25.4)).toFixed(1)} × ${(result.pageSizesPt[0]!.height / (72 / 25.4)).toFixed(1)} mm media with marks; fonts: ${facts.fonts.map((f) => f.replace(/^[A-Z]{6}\+/, '')).join(', ')}` });
    const errors = items.filter((i) => i.level === 'error').length;
    const warnings = items.filter((i) => i.level === 'warning').length;
    const report = await this.prisma.$transaction(async (tx) => {
      const rep = await tx.preflightReport.create({ data: { newspaperId: issueId, newspaperVersion: n.currentVersion, passed: errors === 0, errorCount: errors, warningCount: warnings, results: { items, pdf: facts } as unknown as Prisma.InputJsonValue, printerProfile: null, ranById: u.id } });
      return rep;
    });
    // The proof rendered for preflight is kept as a PROOF export so the team can look at it.
    await this.store(issueId, n.currentVersion, 'PROOF', result.pdf, { cropMarks: true, preflightReportId: report.id }, u, report.id);
    await this.audit.log({ action: 'issue.preflight', actorId: u.id, entityType: 'Newspaper', entityId: issueId, metadata: { passed: report.passed, errors, warnings, version: n.currentVersion } });
    return report;
  }

  async reports(issueId: string) {
    return this.prisma.preflightReport.findMany({ where: { newspaperId: issueId }, orderBy: { createdAt: 'desc' }, take: 20 });
  }

  /** PROOF (any time, watermarked) or PRINT (approved issue with a passed preflight of this version). */
  async export(issueId: string, kind: 'PROOF' | 'PRINT', cropMarks: boolean, u: AuthenticatedUser, watermark = true) {
    const n = await this.prisma.newspaper.findUnique({ where: { id: issueId } });
    if (!n) throw new NotFoundException();
    // A clean PDF (no "PROOF — NOT FOR PRINT") is for the people who may sign off print files.
    if (kind === 'PROOF' && !watermark && !u.permissions.has('issues.export_print') && !u.permissions.has('roles.manage'))
      throw new ForbiddenException({ message: 'Only the Super Admin can make a PDF without the proof watermark', code: 'FORBIDDEN' });
    let reportId: string | null = null;
    if (kind === 'PRINT') {
      if (!u.permissions.has('issues.export_print')) throw new ForbiddenException({ message: 'You cannot export print files', code: 'FORBIDDEN' });
      if (!['PUBLISHED', 'ARCHIVED'].includes(n.status)) throw new ConflictException({ message: 'Print files are produced when the Super Admin approves and publishes the issue.', code: 'NOT_APPROVED' });
      const rep = await this.prisma.preflightReport.findFirst({ where: { newspaperId: issueId, newspaperVersion: n.currentVersion }, orderBy: { createdAt: 'desc' } });
      if (!rep?.passed) throw new ConflictException({ message: 'Run preflight on this version first; print files are produced only after preflight passes.', code: 'PREFLIGHT_REQUIRED' });
      reportId = rep.id;
    }
    const exp = await this.prisma.newspaperExport.create({ data: { newspaperId: issueId, newspaperVersion: n.currentVersion, kind, status: 'RUNNING', startedAt: new Date(), settings: { cropMarks, colour: 'RGB', boxes: 'Trim+Bleed', watermark: kind === 'PROOF' ? watermark : false } as Prisma.InputJsonValue, preflightReportId: reportId, requestedById: u.id } });
    try {
      const { result } = await this.render(issueId, kind === 'PRINT' || !watermark ? 'print' : 'proof', cropMarks);
      if (kind === 'PRINT' && result.preflight.items.some((i) => i.level === 'error')) throw new Error(`The page no longer passes preflight: ${result.preflight.items.filter((i) => i.level === 'error').map((i) => i.message).join(' ')}`);
      const mediaId = await this.saveFile(issueId, n.currentVersion, kind, result.pdf, u);
      await this.prisma.newspaperExport.update({ where: { id: exp.id }, data: { status: 'SUCCEEDED', mediaId, completedAt: new Date() } });
      await this.audit.log({ action: `issue.export.${kind.toLowerCase()}`, actorId: u.id, entityType: 'Newspaper', entityId: issueId, metadata: { exportId: exp.id, version: n.currentVersion } });
    } catch (e) {
      await this.prisma.newspaperExport.update({ where: { id: exp.id }, data: { status: 'FAILED', errorMessage: (e as Error).message.slice(0, 1000), completedAt: new Date() } });
      throw new ConflictException({ message: `Export failed: ${(e as Error).message}`, code: 'EXPORT_FAILED' });
    }
    return this.prisma.newspaperExport.findUniqueOrThrow({ where: { id: exp.id } });
  }

  private async store(issueId: string, version: number, kind: 'PROOF' | 'PRINT', pdf: Buffer, settings: Record<string, unknown>, u: AuthenticatedUser, reportId: string | null) {
    const mediaId = await this.saveFile(issueId, version, kind, pdf, u);
    return this.prisma.newspaperExport.create({ data: { newspaperId: issueId, newspaperVersion: version, kind, status: 'SUCCEEDED', startedAt: new Date(), completedAt: new Date(), settings: settings as Prisma.InputJsonValue, preflightReportId: reportId, mediaId, requestedById: u.id } });
  }

  private async saveFile(issueId: string, version: number, kind: string, pdf: Buffer, u: AuthenticatedUser) {
    const sha = createHash('sha256').update(pdf).digest('hex');
    const key = `issues/${issueId}/v${version}/${kind.toLowerCase()}-${Date.now()}.pdf`;
    await this.storage.put('print', key, pdf, 'application/pdf');
    const m = await this.prisma.media.create({ data: { kind: 'PDF', scope: 'PRINT', bucket: 'print', storageKey: key, originalName: `${kind.toLowerCase()}-v${version}.pdf`, mimeType: 'application/pdf', sizeBytes: BigInt(pdf.length), checksumSha256: sha, isPrivate: true, scanStatus: 'CLEAN', uploadedById: u.id } });
    return m.id;
  }

  /**
   * Final print PDF, produced inside "Approve and publish" right after a passed preflight
   * (the status is still PENDING_APPROVAL at this point, so the normal export gate is bypassed).
   */
  async finalPdf(issueId: string, reportId: string, u: AuthenticatedUser) {
    const n = await this.prisma.newspaper.findUniqueOrThrow({ where: { id: issueId } });
    const exp = await this.prisma.newspaperExport.create({ data: { newspaperId: issueId, newspaperVersion: n.currentVersion, kind: 'PRINT', status: 'RUNNING', startedAt: new Date(), settings: { cropMarks: true, colour: 'RGB', boxes: 'Trim+Bleed', final: true } as Prisma.InputJsonValue, preflightReportId: reportId, requestedById: u.id } });
    try {
      const { result } = await this.render(issueId, 'print', true);
      if (result.preflight.items.some((i) => i.level === 'error')) throw new Error(result.preflight.items.filter((i) => i.level === 'error').map((i) => i.message).join(' '));
      const mediaId = await this.saveFile(issueId, n.currentVersion, 'PRINT', result.pdf, u);
      await this.prisma.newspaperExport.update({ where: { id: exp.id }, data: { status: 'SUCCEEDED', mediaId, completedAt: new Date() } });
      await this.audit.log({ action: 'issue.export.final', actorId: u.id, entityType: 'Newspaper', entityId: issueId, metadata: { exportId: exp.id, version: n.currentVersion } });
      return exp.id;
    } catch (e) {
      await this.prisma.newspaperExport.update({ where: { id: exp.id }, data: { status: 'FAILED', errorMessage: (e as Error).message.slice(0, 1000), completedAt: new Date() } });
      throw new ConflictException({ message: `The final PDF could not be produced: ${(e as Error).message}`, code: 'EXPORT_FAILED' });
    }
  }

  /**
   * E-paper assets for a published issue: page images (WebP, 1800 px and 360 px thumbs)
   * and a reader PDF without crop marks, rendered by the same engine as print. Stored as a
   * DRAFT archive; it becomes public only when the issue is published (see workflow).
   */
  async epaperAssets(issueId: string, u: AuthenticatedUser) {
    const n = await this.prisma.newspaper.findUniqueOrThrow({ where: { id: issueId }, include: { edition: true } });
    const first = await this.prisma.newspaperPage.findFirstOrThrow({ where: { newspaperId: issueId }, orderBy: { pageNumber: 'asc' } });
    const token = this.sign({ i: issueId, m: 'epaper', c: false, v: n.currentVersion });
    const url = `${this.env.ADMIN_INTERNAL_URL.replace(/\/$/, '')}/print/${issueId}?token=${encodeURIComponent(token)}`;
    const { images } = await exclusive(() => renderPageImages({ url, expectedPages: n.pageCount, widthPx: 1800, trimWidthMm: first.widthMm, bleedMm: first.bleedMm }));
    const title = `${n.edition.name} — No. ${n.issueNumber} — ${periodLabel(n.issueDate, n.periodEnd, 'en')} — e-paper`;
    const { result } = { result: await exclusive(() => renderPrintPdf({ url, title, subject: 'Trieagle Times e-paper (free)', expectedPages: n.pageCount, geometry: { trimWidthMm: first.widthMm, trimHeightMm: first.heightMm, bleedMm: first.bleedMm, slugMm: 0 } })) };
    const store = async (buf: Buffer, key: string, mime: string, kind: 'IMAGE' | 'PDF', w?: number, h?: number) => {
      await this.storage.put('media', key, buf, mime);
      const m = await this.prisma.media.create({ data: { kind, scope: 'PRINT', bucket: 'media', storageKey: key, originalName: key.split('/').pop(), mimeType: mime, sizeBytes: BigInt(buf.length), checksumSha256: createHash('sha256').update(buf).digest('hex'), widthPx: w ?? null, heightPx: h ?? null, isPrivate: true, scanStatus: 'CLEAN', uploadedById: u.id } });
      return m.id;
    };
    const base = `epaper/${n.id}/v${n.currentVersion}-${Date.now()}`;
    const pages: { pageNumber: number; imageMediaId: string; thumbMediaId: string; textContent: string }[] = [];
    const dbPages = await this.prisma.newspaperPage.findMany({ where: { newspaperId: issueId }, orderBy: { pageNumber: 'asc' }, include: { blocks: { select: { content: true, isHidden: true, type: true, xMm: true, yMm: true } } } });
    for (const [i, png] of images.entries()) {
      const full = await sharp(png).resize({ width: 1800, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
      const thumb = await sharp(png).resize({ width: 360 }).webp({ quality: 75 }).toBuffer({ resolveWithObject: true });
      // Reading order: top to bottom, left to right; one paragraph per headline/paragraph.
      const text = [...(dbPages[i]?.blocks ?? [])]
        .filter((b) => !b.isHidden && ['HEADLINE', 'SUBHEADLINE', 'KICKER', 'BYLINE', 'TEXT_FLOW', 'CAPTION', 'PULL_QUOTE', 'IMPRINT', 'CORRECTIONS'].includes(b.type))
        .sort((a, b) => a.yMm - b.yMm || a.xMm - b.xMm)
        .flatMap((b) => {
          const c = (b.content ?? {}) as { text?: string | null; paragraphs?: { text: string }[] | null };
          return [b.type === 'HEADLINE' && c.text ? `## ${c.text}` : (c.text ?? ''), ...(c.paragraphs ?? []).map((p) => p.text)];
        })
        .map((t) => t.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 60_000);
      pages.push({
        pageNumber: i + 1,
        imageMediaId: await store(full.data, `${base}/page-${i + 1}.webp`, 'image/webp', 'IMAGE', full.info.width, full.info.height),
        thumbMediaId: await store(thumb.data, `${base}/page-${i + 1}-thumb.webp`, 'image/webp', 'IMAGE', thumb.info.width, thumb.info.height),
        textContent: text,
      });
    }
    const pdfMediaId = await store(result.pdf, `${base}/${n.edition.slug}-${fileDates(n.issueDate, n.periodEnd)}.pdf`, 'application/pdf', 'PDF');
    const archive = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.epaperArchive.findUnique({ where: { newspaperId: issueId } });
      if (existing) await tx.epaperPage.deleteMany({ where: { archiveId: existing.id } });
      // New files for an issue that is already out stay public (never hide a published e-paper).
      const keepPublic = existing?.status === 'PUBLISHED' && ['PUBLISHED', 'ARCHIVED'].includes(n.status);
      const data = { publicationId: n.publicationId, editionId: n.editionId, language: n.language, frequency: n.frequency, issueDate: n.issueDate, periodEnd: n.periodEnd, issueNumber: n.issueNumber, volumeNumber: n.volumeNumber, pageCount: n.pageCount, pdfMediaId, coverMediaId: pages[0]!.thumbMediaId, status: keepPublic ? ('PUBLISHED' as const) : ('DRAFT' as const), fileVersion: (existing?.fileVersion ?? 0) + 1 };
      const a = existing ? await tx.epaperArchive.update({ where: { id: existing.id }, data }) : await tx.epaperArchive.create({ data: { ...data, newspaperId: issueId } });
      await tx.epaperPage.createMany({ data: pages.map((p) => ({ ...p, archiveId: a.id })) });
      return a;
    });
    await this.audit.log({ action: 'epaper.generate', actorId: u.id, entityType: 'EpaperArchive', entityId: archive.id, metadata: { issue: issueId, pages: pages.length } });
    return archive.id;
  }

  /** Makes a generated archive public (called after the issue is published). */
  async releaseEpaper(archiveId: string, u: AuthenticatedUser) {
    await this.prisma.epaperArchive.update({ where: { id: archiveId }, data: { status: 'PUBLISHED', publishedAt: new Date(), publishedById: u.id } });
    await this.audit.log({ action: 'epaper.publish', actorId: u.id, entityType: 'EpaperArchive', entityId: archiveId });
  }

  /** Staff list of e-paper archives (every status), newest first. */
  async epaperList() {
    const rows = await this.prisma.epaperArchive.findMany({
      orderBy: [{ issueDate: 'desc' }, { issueNumber: 'desc' }],
      take: 200,
      include: { edition: { select: { name: true } }, publication: { select: { name: true } }, newspaper: { select: { id: true, status: true } } },
    });
    const s = await this.prisma.systemSetting.findUnique({ where: { key: 'epaper.policy' } });
    return { items: rows, policy: { allowPdfDownload: (s?.value as { allowPdfDownload?: boolean } | null)?.allowPdfDownload ?? true } };
  }

  /** Super Admin: take a published e-paper off the public site, or put it back. Audit-logged. */
  async setEpaperVisibility(id: string, visible: boolean, reason: string | undefined, u: AuthenticatedUser) {
    const a = await this.prisma.epaperArchive.findUnique({ where: { id }, include: { newspaper: { select: { status: true } } } });
    if (!a) throw new NotFoundException();
    if (visible && a.newspaper && !['PUBLISHED', 'ARCHIVED'].includes(a.newspaper.status)) throw new ConflictException({ code: 'NOT_APPROVED', message: 'Only an approved and published issue can appear in the e-paper' });
    if (!visible && !reason?.trim()) throw new BadRequestException({ code: 'COMMENT_REQUIRED', message: 'Please give a reason for withdrawing this e-paper' });
    await this.prisma.epaperArchive.update({ where: { id }, data: visible ? { status: 'PUBLISHED', publishedAt: a.publishedAt ?? new Date(), publishedById: a.publishedById ?? u.id } : { status: 'DRAFT' } });
    await this.audit.log({ action: visible ? 'epaper.restore' : 'epaper.withdraw', actorId: u.id, entityType: 'EpaperArchive', entityId: id, metadata: reason ? { reason: reason.trim() } : undefined });
    return { ok: true };
  }

  async setEpaperPolicy(allowPdfDownload: boolean, u: AuthenticatedUser) {
    await this.prisma.systemSetting.upsert({ where: { key: 'epaper.policy' }, create: { key: 'epaper.policy', value: { allowPdfDownload } }, update: { value: { allowPdfDownload } } });
    await this.audit.log({ action: 'epaper.policy', actorId: u.id, entityType: 'SystemSetting', entityId: 'epaper.policy', metadata: { allowPdfDownload } });
    return { allowPdfDownload };
  }

  async exports(issueId: string) {
    const rows = await this.prisma.newspaperExport.findMany({ where: { newspaperId: issueId }, orderBy: { queuedAt: 'desc' }, take: 50, include: { media: { select: { sizeBytes: true } } } });
    return rows.map((r) => ({ ...r, media: r.media ? { sizeBytes: Number(r.media.sizeBytes) } : null }));
  }

  async download(exportId: string, u: AuthenticatedUser) {
    const e = await this.exportFor(exportId, u);
    await this.audit.log({ action: 'issue.export.download', actorId: u.id, entityType: 'NewspaperExport', entityId: exportId, metadata: { kind: e.kind } });
    return this.fileOf(e);
  }

  /**
   * A short-lived direct link for the browser to download the PDF itself (shows its own progress,
   * never blocked as an "automatic download"). Same permission checks as `download`.
   */
  async downloadLink(exportId: string, u: AuthenticatedUser) {
    const e = await this.exportFor(exportId, u);
    await this.audit.log({ action: 'issue.export.download', actorId: u.id, entityType: 'NewspaperExport', entityId: exportId, metadata: { kind: e.kind, link: true } });
    const t = this.storage.signToken(`export:${exportId}`, 600);
    return { url: `/api/v1/exports/${exportId}/file?exp=${t.exp}&sig=${t.sig}` };
  }

  /** The file behind a signed link from `downloadLink`. */
  async signedFile(exportId: string, exp: string, sig: string) {
    if (!this.storage.verifyToken(`export:${exportId}`, Number(exp), String(sig ?? ''))) throw new ForbiddenException({ message: 'This download link has expired — click Download again', code: 'BAD_SIGNATURE' });
    const e = await this.prisma.newspaperExport.findUnique({ where: { id: exportId }, include: { media: true, newspaper: { include: { edition: true } } } });
    if (!e?.media) throw new NotFoundException();
    return this.fileOf(e);
  }

  private async exportFor(exportId: string, u: AuthenticatedUser) {
    const e = await this.prisma.newspaperExport.findUnique({ where: { id: exportId }, include: { media: true, newspaper: { include: { edition: true } } } });
    if (!e?.media) throw new NotFoundException();
    if (e.kind === 'PRINT' && !u.permissions.has('issues.export_print')) throw new ForbiddenException({ message: 'You cannot download print files', code: 'FORBIDDEN' });
    return e;
  }

  private async fileOf(e: NonNullable<Awaited<ReturnType<PrintService['exportFor']>>>) {
    const clean = e.kind === 'PROOF' && (e.settings as { watermark?: boolean } | null)?.watermark === false;
    const name = `${e.newspaper.edition.slug}-${fileDates(e.newspaper.issueDate, e.newspaper.periodEnd)}-no${e.newspaper.issueNumber}-v${e.newspaperVersion}-${clean ? 'clean' : e.kind.toLowerCase()}.pdf`;
    return { stream: await this.storage.get('print', e.media!.storageKey), name, size: Number(e.media!.sizeBytes) };
  }
}
