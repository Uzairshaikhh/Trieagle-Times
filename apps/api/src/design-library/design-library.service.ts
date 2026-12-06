import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { Prisma } from '@trieagle/database';
import { TEMPLATE_CATEGORIES, familyFromPages, type SourceBlock, type SourcePage, type TemplateCategory, type TextStyle } from '@trieagle/template-schema';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { VirusScanService } from '../common/virus-scan.service.js';
import { StorageService } from '../storage/storage.service.js';
import { TemplatesService } from '../templates/templates.service.js';
import { analyseImage, analysePdf, sniff, unsafeSvg, REGION_TYPES, type AnalysisResult, type Region } from './analysis.js';

export const DESIGN_MAX_BYTES = 60 * 1024 * 1024;

export interface ReconPage {
  pageNumber: number;
  language?: 'en' | 'hi' | null;
  role?: 'FRONT' | 'NATIONAL_STATE' | 'CITY_REGIONAL' | 'BACK' | 'INSIDE' | null;
  columns?: number;
  gutterMm?: number;
  regions: Region[];
}
export interface Target {
  mode: 'house' | 'source' | 'custom';
  trimWidthMm: number;
  trimHeightMm: number;
  bleedMm: number;
  margins: { top: number; right: number; bottom: number; left: number };
}
const HOUSE: Target = { mode: 'house', trimWidthMm: 280, trimHeightMm: 430, bleedMm: 3, margins: { top: 12, right: 10, bottom: 12, left: 10 } };
const PALETTE = { ink: '#111111', muted: '#555555', accent: '#C8102E', blue: '#2459A8', navy: '#0B2545', rule: '#555555', tint: '#F2F2F2', paper: '#FFFFFF' };

const st = (s: Partial<TextStyle> & Pick<TextStyle, 'fontFamily' | 'fontWeight' | 'fontSizePt' | 'leadingPt'>): TextStyle => ({ italic: false, trackingEm: 0, align: 'left', transform: 'none', color: 'ink', paragraphSpacePt: 0, firstLineIndentEm: 0, dropCapLines: 0, ...s });
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Design library: uploaded reference designs (PDF, PNG, JPEG, SVG). Three things are kept
 * apart and labelled as such:
 *   1. the ORIGINAL artwork — stored unchanged, private, never edited;
 *   2. the RECONSTRUCTION — regions (suggested from the PDF's real text/image layer, or
 *      drawn by hand) that become a template of genuinely editable frames;
 *   3. the OUTPUT — issues built from that template, printed and released to the e-paper.
 * A reconstructed design becomes a reusable master only after Super Admin approval.
 */
@Injectable()
export class DesignLibraryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly templates: TemplatesService,
    private readonly scanner: VirusScanService,
  ) {}

  private async storeOriginal(file: Express.Multer.File, kind: string, u: AuthenticatedUser) {
    const key = `designs/originals/${randomUUID()}${kind === 'PDF' ? '.pdf' : kind === 'SVG' ? '.svg' : kind === 'PNG' ? '.png' : '.jpg'}`;
    const mime = kind === 'PDF' ? 'application/pdf' : kind === 'SVG' ? 'image/svg+xml' : kind === 'PNG' ? 'image/png' : 'image/jpeg';
    const scanStatus = await this.scanner.checkUpload(file.buffer, `design ${file.originalname ?? ''}`);
    await this.storage.put('private', key, file.buffer, mime);
    return this.prisma.media.create({ data: { kind: kind === 'PDF' ? 'PDF' : 'IMAGE', scope: 'PRINT', bucket: 'private', storageKey: key, originalName: (file.originalname || 'design').slice(0, 200), mimeType: mime, sizeBytes: BigInt(file.size), checksumSha256: createHash('sha256').update(file.buffer).digest('hex'), isPrivate: true, scanStatus, uploadedById: u.id } });
  }

  private async storePreview(page: AnalysisResult['pages'][number], u: AuthenticatedUser) {
    const base = `designs/previews/${randomUUID()}`;
    await this.storage.put('media', `${base}-web.webp`, page.preview, 'image/webp');
    await this.storage.put('media', `${base}-thumb.webp`, page.thumb, 'image/webp');
    return this.prisma.media.create({
      data: {
        kind: 'IMAGE',
        scope: 'PRINT',
        bucket: 'media',
        storageKey: `${base}-web.webp`,
        originalName: `design-page-${page.analysis.pageNumber}.webp`,
        mimeType: 'image/webp',
        sizeBytes: BigInt(page.preview.length),
        checksumSha256: createHash('sha256').update(page.preview).digest('hex'),
        widthPx: page.widthPx,
        heightPx: page.heightPx,
        isPrivate: true,
        scanStatus: 'CLEAN',
        uploadedById: u.id,
        renditions: { web: { key: `${base}-web.webp`, width: page.widthPx, height: page.heightPx }, thumb: { key: `${base}-thumb.webp`, width: 360, height: Math.round((360 * page.heightPx) / page.widthPx) } },
      },
    });
  }

  /** Validates the file by its content (not its name) and analyses it locally. */
  private async read(file: Express.Multer.File | undefined, sizeMm?: { widthMm: number; heightMm: number }) {
    if (!file?.buffer?.length) throw new BadRequestException({ message: 'Choose a PDF, PNG, JPEG or SVG file', code: 'NO_FILE' });
    if (file.size > DESIGN_MAX_BYTES) throw new BadRequestException({ message: 'Design files can be at most 60 MB', code: 'TOO_LARGE' });
    const kind = sniff(file.buffer, file.originalname ?? '');
    if (!kind) throw new BadRequestException({ message: 'Only PDF, PNG, JPEG and SVG designs are supported. Other formats (InDesign, Quark, CorelDRAW, Word) have no reliable importer here — export them to PDF first.', code: 'UNSUPPORTED_TYPE' });
    if (kind === 'SVG') {
      const why = unsafeSvg(file.buffer.toString('utf8'));
      if (why) throw new BadRequestException({ message: `This SVG was refused because it ${why}.`, code: 'UNSAFE_SVG' });
    }
    try {
      const res = kind === 'PDF' ? await analysePdf(file.buffer) : await analyseImage(file.buffer, kind === 'SVG' ? 'SVG' : 'IMAGE', sizeMm);
      return { kind, res };
    } catch (e) {
      const err = e as { code?: string; message?: string };
      throw new BadRequestException({ message: err.code === 'TOO_MANY_PAGES' ? err.message : `The file could not be read as a ${kind}: ${err.message ?? 'unknown error'}`, code: err.code ?? 'UNREADABLE' });
    }
  }

  /** Front pages without a text layer still need a masthead; suggest regions only where there is evidence. */
  private initialRegions(res: AnalysisResult, language: 'en' | 'hi', offset = 0): ReconPage[] {
    return res.pages.map((p) => ({
      pageNumber: p.analysis.pageNumber + offset,
      language: p.analysis.legacyHindi ? 'hi' : language,
      columns: 10,
      gutterMm: 4,
      regions: p.analysis.suggestions,
    }));
  }

  async upload(file: Express.Multer.File | undefined, dto: { name: string; category: string; language: 'en' | 'hi'; widthMm?: number; heightMm?: number; notes?: string; target?: 'house' | 'source' }, u: AuthenticatedUser, parentId?: string) {
    if (!(TEMPLATE_CATEGORIES as readonly string[]).includes(dto.category) || dto.category === 'OFFICIAL_REFERENCE') throw new BadRequestException({ message: 'Choose a design category', code: 'INVALID_CATEGORY' });
    const size = dto.widthMm && dto.heightMm ? { widthMm: dto.widthMm, heightMm: dto.heightMm } : undefined;
    const { kind, res } = await this.read(file, size);
    const original = await this.storeOriginal(file!, kind, u);
    const first = res.pages[0]!.analysis;
    const parent = parentId ? await this.prisma.designUpload.findUnique({ where: { id: parentId } }) : null;
    const target: Target = dto.target === 'source' ? { mode: 'source', trimWidthMm: first.widthMm, trimHeightMm: first.heightMm, bleedMm: 3, margins: { top: 10, right: 10, bottom: 10, left: 10 } } : HOUSE;
    // A new version keeps the reconstruction when the page count matches.
    const regions = parent && (parent.regions as { pages?: ReconPage[] } | null)?.pages?.length === res.pages.length ? (parent.regions as unknown as { pages: ReconPage[] }) : { pages: this.initialRegions(res, dto.language) };
    const up = await this.prisma.designUpload.create({
      data: {
        name: dto.name.trim().slice(0, 120),
        category: dto.category as never,
        language: dto.language,
        version: parent ? parent.version + 1 : 1,
        parentId: parent?.id ?? null,
        sourceKind: kind === 'PDF' ? 'PDF' : kind === 'SVG' ? 'SVG' : 'IMAGE',
        originalMediaId: original.id,
        pageCount: res.pages.length,
        widthMm: first.widthMm,
        heightMm: first.heightMm,
        target: (parent?.target as Prisma.InputJsonValue) ?? (target as unknown as Prisma.InputJsonValue),
        notes: dto.notes?.trim().slice(0, 2000) || null,
        analysis: { findings: res.findings, pages: res.pages.map((p) => ({ ...p.analysis, suggestions: undefined })) } as unknown as Prisma.InputJsonValue,
        regions: regions as unknown as Prisma.InputJsonValue,
        uploadedById: u.id,
      },
    });
    for (const p of res.pages) {
      const prev = await this.storePreview(p, u);
      await this.prisma.designUploadPage.create({ data: { uploadId: up.id, pageNumber: p.analysis.pageNumber, widthMm: p.analysis.widthMm, heightMm: p.analysis.heightMm, previewMediaId: prev.id, thumbMediaId: prev.id, analysis: { ...p.analysis } as unknown as Prisma.InputJsonValue } });
    }
    await this.audit.log({ action: parent ? 'design.version' : 'design.upload', actorId: u.id, entityType: 'DesignUpload', entityId: up.id, metadata: { kind, pages: res.pages.length, name: up.name, parent: parent?.id } });
    return this.detail(up.id);
  }

  /** Adds pages (from a PDF or image) to the end, or replaces one page when `replace` is given. */
  async addPages(id: string, file: Express.Multer.File | undefined, replace: number | undefined, u: AuthenticatedUser) {
    const up = await this.editable(id);
    const { res } = await this.read(file);
    const recon = (up.regions as unknown as { pages: ReconPage[] }) ?? { pages: [] };
    if (replace !== undefined) {
      if (res.pages.length !== 1) throw new BadRequestException({ message: 'Replace a page with a single-page file', code: 'ONE_PAGE' });
      const row = await this.prisma.designUploadPage.findUnique({ where: { uploadId_pageNumber: { uploadId: id, pageNumber: replace } } });
      if (!row) throw new NotFoundException({ message: 'Page not found', code: 'PAGE_NOT_FOUND' });
      const prev = await this.storePreview(res.pages[0]!, u);
      await this.prisma.designUploadPage.update({ where: { id: row.id }, data: { previewMediaId: prev.id, thumbMediaId: prev.id, widthMm: res.pages[0]!.analysis.widthMm, heightMm: res.pages[0]!.analysis.heightMm, analysis: res.pages[0]!.analysis as unknown as Prisma.InputJsonValue } });
      recon.pages = recon.pages.map((p) => (p.pageNumber === replace ? { ...this.initialRegions(res, up.language)[0]!, pageNumber: replace } : p));
    } else {
      if (up.pageCount + res.pages.length > 24) throw new BadRequestException({ message: 'A design can have at most 24 pages', code: 'TOO_MANY_PAGES' });
      for (const p of res.pages) {
        const prev = await this.storePreview(p, u);
        await this.prisma.designUploadPage.create({ data: { uploadId: id, pageNumber: up.pageCount + p.analysis.pageNumber, widthMm: p.analysis.widthMm, heightMm: p.analysis.heightMm, previewMediaId: prev.id, thumbMediaId: prev.id, analysis: p.analysis as unknown as Prisma.InputJsonValue } });
      }
      recon.pages.push(...this.initialRegions(res, up.language, up.pageCount));
    }
    await this.prisma.designUpload.update({ where: { id }, data: { pageCount: replace !== undefined ? up.pageCount : up.pageCount + res.pages.length, regions: recon as unknown as Prisma.InputJsonValue } });
    await this.audit.log({ action: replace !== undefined ? 'design.page.replace' : 'design.page.add', actorId: u.id, entityType: 'DesignUpload', entityId: id, metadata: { pages: res.pages.length, replace } });
    return this.detail(id);
  }

  async list(q: { status?: string; q?: string }) {
    const term = q.q?.trim().slice(0, 80);
    const rows = await this.prisma.designUpload.findMany({
      where: { ...(q.status ? { status: q.status as never } : { status: { not: 'ARCHIVED' } }), ...(term ? { name: { contains: term, mode: 'insensitive' } } : {}) },
      orderBy: { updatedAt: 'desc' },
      take: 200,
      include: { pages: { orderBy: { pageNumber: 'asc' }, take: 1 }, template: { select: { id: true, familyKey: true, status: true } } },
    });
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.uploadedById))] } }, select: { id: true, displayName: true } })).map((p) => [p.id, p.displayName]));
    return rows.map((r) => ({ id: r.id, name: r.name, category: r.category, language: r.language, status: r.status, version: r.version, sourceKind: r.sourceKind, pageCount: r.pageCount, widthMm: r.widthMm, heightMm: r.heightMm, createdAt: r.createdAt, uploadedBy: people.get(r.uploadedById) ?? null, template: r.template, cover: r.pages[0]?.previewMediaId ? this.storage.signFilePath(r.pages[0].previewMediaId, 'thumb', 6 * 3600) : null }));
  }

  async detail(id: string) {
    const up = await this.prisma.designUpload.findUnique({ where: { id }, include: { pages: { orderBy: { pageNumber: 'asc' } }, template: { select: { id: true, familyKey: true, name: true, status: true } }, original: { select: { originalName: true, sizeBytes: true, mimeType: true } } } });
    if (!up) throw new NotFoundException();
    const versions = await this.prisma.designUpload.findMany({ where: { OR: [{ id: up.parentId ?? undefined }, { parentId: up.id }, ...(up.parentId ? [{ parentId: up.parentId }] : [])] }, select: { id: true, version: true, status: true, createdAt: true }, orderBy: { version: 'asc' } });
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [up.uploadedById, up.reviewedById].filter((x): x is string => Boolean(x)) } }, select: { id: true, displayName: true } })).map((p) => [p.id, p.displayName]));
    return {
      ...up,
      uploadedBy: people.get(up.uploadedById) ?? null,
      reviewedBy: up.reviewedById ? (people.get(up.reviewedById) ?? null) : null,
      original: up.original ? { name: up.original.originalName, sizeBytes: Number(up.original.sizeBytes), mimeType: up.original.mimeType } : null,
      versions: [...versions.filter((v) => v.id !== up.id), { id: up.id, version: up.version, status: up.status, createdAt: up.createdAt }].sort((a, b) => a.version - b.version),
      editable: ['DRAFT', 'REJECTED'].includes(up.status),
      pages: up.pages.map((p) => ({ pageNumber: p.pageNumber, widthMm: p.widthMm, heightMm: p.heightMm, analysis: p.analysis, preview: p.previewMediaId ? this.storage.signFilePath(p.previewMediaId, 'web', 6 * 3600) : null, thumb: p.thumbMediaId ? this.storage.signFilePath(p.thumbMediaId, 'thumb', 6 * 3600) : null })),
      regionTypes: REGION_TYPES,
    };
  }

  async original(id: string) {
    const up = await this.prisma.designUpload.findUnique({ where: { id }, include: { original: true } });
    if (!up?.original) throw new NotFoundException();
    return { stream: await this.storage.get('private', up.original.storageKey), name: up.original.originalName, mime: up.original.mimeType };
  }

  private async editable(id: string) {
    const up = await this.prisma.designUpload.findUnique({ where: { id } });
    if (!up) throw new NotFoundException();
    if (!['DRAFT', 'REJECTED'].includes(up.status)) throw new ConflictException({ message: up.status === 'SUBMITTED' ? 'This design is with the Super Admin for approval' : 'Approved or archived designs are kept as they are — upload a new version to change it', code: 'DESIGN_LOCKED' });
    return up;
  }

  async saveReconstruction(id: string, body: { pages: ReconPage[]; target?: Partial<Target> }, u: AuthenticatedUser) {
    const up = await this.editable(id);
    const pages = body.pages.map((p) => {
      if (!Number.isInteger(p.pageNumber) || p.pageNumber < 1 || p.pageNumber > up.pageCount) throw new BadRequestException({ message: `Unknown page ${p.pageNumber}`, code: 'PAGE_NOT_FOUND' });
      return {
        pageNumber: p.pageNumber,
        language: p.language === 'hi' || p.language === 'en' ? p.language : null,
        role: p.role ?? null,
        columns: Math.max(1, Math.min(24, Math.round(p.columns ?? 10))),
        gutterMm: Math.max(0, Math.min(12, Number(p.gutterMm ?? 4))),
        regions: (p.regions ?? []).slice(0, 300).map((r) => {
          if (!REGION_TYPES.includes(r.type)) throw new BadRequestException({ message: `Unknown region type ${String(r.type)}`, code: 'INVALID_REGION' });
          const n = [r.xMm, r.yMm, r.widthMm, r.heightMm].map(Number);
          if (n.some((x) => !Number.isFinite(x)) || n[2]! <= 0 || n[3]! <= 0) throw new BadRequestException({ message: 'Every region needs a position and a size', code: 'INVALID_REGION' });
          return { id: String(r.id ?? randomUUID()).slice(0, 40), type: r.type, xMm: r2(n[0]!), yMm: r2(n[1]!), widthMm: r2(n[2]!), heightMm: r2(n[3]!), ...(r.columns ? { columns: Math.max(1, Math.min(8, Math.round(r.columns))) } : {}), ...(r.group ? { group: String(r.group).slice(0, 40) } : {}), ...(r.hint ? { hint: r.hint } : {}), ...(r.props ? { props: r.props } : {}), source: r.source === 'auto' ? 'auto' : 'manual' };
        }),
      };
    });
    const target = body.target ? { ...((up.target as unknown as Target) ?? HOUSE), ...body.target } : undefined;
    if (target && (target.trimWidthMm < 100 || target.trimHeightMm < 100 || target.trimWidthMm > 1200 || target.trimHeightMm > 1200)) throw new BadRequestException({ message: 'Page size must be between 100 and 1200 mm', code: 'INVALID_SIZE' });
    await this.prisma.designUpload.update({ where: { id }, data: { regions: { pages } as unknown as Prisma.InputJsonValue, ...(target ? { target: target as unknown as Prisma.InputJsonValue } : {}) } });
    await this.audit.log({ action: 'design.reconstruct', actorId: u.id, entityType: 'DesignUpload', entityId: id, metadata: { regions: pages.reduce((a, p) => a + p.regions.length, 0) } });
    return this.detail(id);
  }

  /** Turns the reconstruction into a template family (exact frames, editable text and image frames). */
  private familyFor(up: { id: string; name: string; category: string; language: 'en' | 'hi'; pageCount: number; widthMm: number; heightMm: number; target: unknown; regions: unknown; notes: string | null }) {
    const recon = (up.regions as { pages?: ReconPage[] } | null)?.pages ?? [];
    const target = (up.target as Target | null) ?? HOUSE;
    const sx = target.trimWidthMm / up.widthMm;
    const sy = target.trimHeightMm / up.heightMm;
    const ts = sx; // type follows the column width
    const missing: string[] = [];
    const pages: SourcePage[] = [];
    for (let n = 1; n <= up.pageCount; n++) {
      const p = recon.find((x) => x.pageNumber === n) ?? { pageNumber: n, regions: [] };
      const lang = p.language ?? up.language;
      const hi = lang === 'hi';
      if (!p.regions.length) missing.push(`Page ${n} has no regions yet`);
      // Story groups: each headline collects the frames below it in its columns.
      const regs = [...p.regions].sort((a, b) => a.yMm - b.yMm || a.xMm - b.xMm);
      const heads = regs.filter((r) => r.type === 'HEADLINE');
      const groupOf = new Map<string, string>();
      heads.forEach((h, i) => groupOf.set(h.id, h.group ?? `story-${i + 1}`));
      for (const r of regs) {
        if (r.group) {
          groupOf.set(r.id, r.group);
          continue;
        }
        if (!['TEXT_FLOW', 'IMAGE', 'SUBHEADLINE', 'KICKER', 'CAPTION'].includes(r.type)) continue;
        const cx = r.xMm + r.widthMm / 2;
        const owner = heads.filter((h) => h.yMm <= r.yMm + 2 && ((cx >= h.xMm - 5 && cx <= h.xMm + h.widthMm + 5) || (r.xMm >= h.xMm - 5 && r.xMm <= h.xMm + h.widthMm))).sort((a, b) => b.yMm - a.yMm)[0];
        if (owner) groupOf.set(r.id, groupOf.get(owner.id)!);
      }
      const groupOrder = [...new Set(heads.map((h) => groupOf.get(h.id)!))];
      const priority = (g: string) => groupOrder.indexOf(g) + 1 || 9;
      const kindFor = (g: string) => (priority(g) === 1 ? 'lead' : priority(g) <= 3 ? 'secondary' : 'brief') as 'lead' | 'secondary' | 'brief';
      const headStyle = (r: Region): TextStyle => {
        const size = Math.max(10, Math.min(110, (r.hint?.fontSizePt ?? (r.heightMm > 30 ? 40 : 24)) * ts));
        const name = r.hint?.fontName ?? '';
        const fam = hi ? 'Noto Sans Devanagari' : /impact|anton|haettenschweiler|bebas/i.test(name) ? 'Anton' : /condensed|bernard|oswald|narrow|compressed/i.test(name) ? 'Oswald' : /times|georgia|garamond|cambria|caslon|bodoni|serif/i.test(name) ? 'Tinos' : 'Arimo';
        return st({ color: r.props?.['layer'] === 'overlay' && r.props?.['textShadow'] !== 'light' ? 'paper' : 'ink', fontFamily: fam, fontWeight: hi ? 800 : fam === 'Anton' ? 400 : 700, fontSizePt: r2(size), leadingPt: r2(size * (hi ? 1.3 : 1.08)), align: r.hint?.align === 'center' ? 'center' : 'left', transform: !hi && /impact|anton|condensed|bernard|oswald/i.test(name) ? 'uppercase' : 'none', fit: { minSizePt: r2(Math.max(8, size * 0.65)), maxSizePt: r2(Math.min(120, size * 1.25)) } });
      };
      const bodySize = Math.max(8, Math.min(12, (p.regions.find((r) => r.type === 'TEXT_FLOW')?.hint?.fontSizePt ?? (hi ? 10 : 9.5)) * (hi ? 0.88 : 1)));
      const body = hi ? st({ fontFamily: 'Noto Serif Devanagari', fontWeight: 400, fontSizePt: r2(bodySize), leadingPt: r2(bodySize * 1.4), align: 'justify', firstLineIndentEm: 1 }) : st({ fontFamily: 'Arimo', fontWeight: 400, fontSizePt: r2(bodySize), leadingPt: r2(bodySize * 1.22), align: 'justify', firstLineIndentEm: 1.2 });
      const small = (weight: number, size: number, color = 'ink') => (hi ? st({ fontFamily: 'Mukta', fontWeight: weight, fontSizePt: size + 1, leadingPt: r2((size + 1) * 1.3), color }) : st({ fontFamily: 'Arimo', fontWeight: weight, fontSizePt: size, leadingPt: r2(size * 1.2), color }));
      // Threads: several text frames in one story flow column by column.
      const texts = new Map<string, Region[]>();
      for (const r of regs) if (r.type === 'TEXT_FLOW' && groupOf.get(r.id)) texts.set(groupOf.get(r.id)!, [...(texts.get(groupOf.get(r.id)!) ?? []), r]);
      const next = new Map<string, string>();
      for (const list of texts.values()) {
        const order = [...list].sort((a, b) => a.xMm - b.xMm || a.yMm - b.yMm);
        for (let i = 0; i + 1 < order.length; i++) next.set(order[i]!.id, order[i + 1]!.id);
      }
      const name = (r: Region, i: number) => `${r.type.toLowerCase().replace('_', '-')}-${i + 1}`;
      const names = new Map(regs.map((r, i) => [r.id, name(r, i)]));
      const blocks: SourceBlock[] = regs.map((r) => {
        const g = groupOf.get(r.id);
        // Narrow kicker frames stay static (a story's section name would not fit them).
        const slot = g && !(r.type === 'KICKER' && r.widthMm * sx < 30) ? { kind: r.type === 'IMAGE' ? ('photo' as const) : kindFor(g), priority: priority(g), group: g } : null;
        const geo = { xMm: r2(Math.max(-target.bleedMm, r.xMm * sx)), yMm: r2(Math.max(-target.bleedMm, r.yMm * sy)), widthMm: r2(Math.min(r.widthMm * sx, target.trimWidthMm + target.bleedMm - r.xMm * sx)), heightMm: r2(Math.min(r.heightMm * sy, target.trimHeightMm + target.bleedMm - r.yMm * sy)) };
        const base = { name: names.get(r.id)!, ...geo, layer: r.props?.['layer'] === 'overlay' ? ('overlay' as const) : ('base' as const) };
        switch (r.type) {
          case 'MASTHEAD':
            return { ...base, type: 'MASTHEAD', isProtected: true, props: { composition: 'trieagle-official', infoStrip: true, showSections: true, showRegistration: true, showTagline: true, ...(r.props ?? {}) } };
          case 'FOLIO':
            return { ...base, type: 'FOLIO', style: { key: 'folio', text: small(700, 11, 'paper') }, props: { variant: 'blue-bar', logo: true, ...(r.props ?? {}) } };
          case 'HEADLINE':
            return { ...base, type: 'HEADLINE', style: { key: `headline${Math.round((r.hint?.fontSizePt ?? 24) * ts)}`, text: headStyle(r) }, slot, props: r.props ?? {} };
          case 'SUBHEADLINE':
            return { ...base, type: 'SUBHEADLINE', style: { key: 'deck', text: hi ? st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 700, fontSizePt: 11, leadingPt: 15 }) : st({ fontFamily: 'Arimo', fontWeight: 700, fontSizePt: r2(Math.min(16, (r.hint?.fontSizePt ?? 10) * ts)), leadingPt: r2(Math.min(16, (r.hint?.fontSizePt ?? 10) * ts) * 1.2) }) }, slot, props: r.props ?? {} };
          case 'KICKER':
            return { ...base, type: 'KICKER', style: { key: 'dateline', text: small(700, 8.5) }, slot, props: r.props ?? {} };
          case 'TEXT_FLOW':
            return { ...base, type: 'TEXT_FLOW', style: { key: 'bodyText', text: body }, slot, next: next.get(r.id) ? names.get(next.get(r.id)!) : null, props: { columns: r.columns ?? 1, ...(r.props ?? {}) } };
          case 'IMAGE':
            return { ...base, type: 'IMAGE', slot, props: { fit: 'cover', ...(r.props ?? {}) } };
          case 'CAPTION':
            return { ...base, type: 'CAPTION', style: { key: 'caption', text: hi ? st({ fontFamily: 'Noto Sans Devanagari', fontWeight: 400, fontSizePt: 8, leadingPt: 11, color: 'muted' }) : st({ fontFamily: 'Arimo', fontWeight: 400, italic: true, fontSizePt: 7.5, leadingPt: 9, color: 'muted' }) }, slot, props: r.props ?? {} };
          case 'AD_ZONE':
            return { ...base, type: 'AD_ZONE', isProtected: true, slot: { kind: 'ad', priority: 1 }, props: { label: hi ? 'विज्ञापन' : 'ADVERTISEMENT', ...(r.props ?? {}) } };
          case 'IMPRINT':
            return { ...base, type: 'IMPRINT', isProtected: true, style: { key: 'imprint', text: { ...small(400, 8), align: 'center' } }, props: { source: 'publication-profile', ...(r.props ?? {}) } };
          case 'RULE':
            return { ...base, type: 'RULE', props: { style: 'dotted', ...(r.props ?? {}) } };
          case 'SECTION_LABEL':
            return { ...base, type: 'SECTION_LABEL', style: { key: 'sectionLabel', text: small(700, 11, 'blue') }, props: r.props ?? {} };
          default:
            return { ...base, type: 'BOX', props: r.props ?? {} };
        }
      });
      pages.push({ role: p.role ?? undefined, language: lang, columns: p.columns ?? 10, gutterMm: p.gutterMm ?? 4, blocks });
    }
    const category = (up.pageCount < 4 ? 'CUSTOM' : up.category) as TemplateCategory;
    const { family, notes } = familyFromPages({ familyKey: 'TT-CUS-0000', name: up.name, category, description: up.notes?.trim() || `Reconstructed from the uploaded design “${up.name}”.`, language: up.language, page: { trimWidthMm: target.trimWidthMm, trimHeightMm: target.trimHeightMm, bleedMm: target.bleedMm, margins: target.margins }, palette: PALETTE, pages, styleTags: ['uploaded', 'reconstructed'] });
    return { family, notes, missing };
  }

  /** Builds (or rebuilds) the editable template from the reconstruction. The template stays a DRAFT. */
  async build(id: string, u: AuthenticatedUser) {
    const up = await this.editable(id);
    const { family, notes, missing } = this.familyFor(up);
    if (missing.length) throw new BadRequestException({ message: `Finish the reconstruction first: ${missing.join('; ')}.`, code: 'RECONSTRUCTION_INCOMPLETE' });
    const pages = await this.prisma.designUploadPage.findMany({ where: { uploadId: id }, orderBy: { pageNumber: 'asc' } });
    const recon = (up.regions as { pages?: ReconPage[] } | null)?.pages ?? [];
    let templateId = up.templateId;
    let warnings: unknown[] = [];
    const tpl = templateId ? await this.prisma.newspaperTemplate.findUnique({ where: { id: templateId } }) : null;
    if (tpl && ['DRAFT', 'REJECTED'].includes(tpl.status)) {
      await this.prisma.newspaperTemplate.update({ where: { id: tpl.id }, data: { status: 'DRAFT' } });
      await this.templates.saveVersion(tpl.id, family, `Rebuilt from design upload v${up.version}`, u);
    } else {
      const res = await this.templates.installCustom(family, u, {
        changeNote: `Reconstructed from design upload “${up.name}” v${up.version}`,
        references: pages.filter((p) => p.previewMediaId).map((p) => ({ mediaId: p.previewMediaId!, title: `${up.name} — original page ${p.pageNumber}`, pageIndex: p.pageNumber - 1, language: recon.find((r) => r.pageNumber === p.pageNumber)?.language ?? up.language })),
      });
      templateId = res.id;
      warnings = res.warnings;
      await this.prisma.designUpload.update({ where: { id }, data: { templateId } });
    }
    await this.audit.log({ action: 'design.build', actorId: u.id, entityType: 'DesignUpload', entityId: id, metadata: { templateId } });
    return { templateId, notes, warnings, design: await this.detail(id) };
  }

  /** Submits the reconstructed design to the Super Admin (builds it first if needed). */
  async submit(id: string, u: AuthenticatedUser) {
    const up = await this.editable(id);
    let templateId = up.templateId;
    if (!templateId) templateId = (await this.build(id, u)).templateId;
    const tpl = await this.prisma.newspaperTemplate.findUnique({ where: { id: templateId! } });
    if (tpl && ['DRAFT', 'REJECTED'].includes(tpl.status)) await this.templates.submit(templateId!, u);
    await this.prisma.designUpload.update({ where: { id }, data: { status: 'SUBMITTED', submittedAt: new Date() } });
    await this.audit.log({ action: 'design.submit', actorId: u.id, entityType: 'DesignUpload', entityId: id, metadata: { templateId } });
    return this.detail(id);
  }

  async archive(id: string, u: AuthenticatedUser) {
    const up = await this.prisma.designUpload.findUnique({ where: { id } });
    if (!up) throw new NotFoundException();
    if (up.status === 'SUBMITTED') throw new ConflictException({ message: 'This design is with the Super Admin for approval', code: 'DESIGN_LOCKED' });
    await this.prisma.designUpload.update({ where: { id }, data: { status: 'ARCHIVED' } });
    await this.audit.log({ action: 'design.archive', actorId: u.id, entityType: 'DesignUpload', entityId: id });
    return this.detail(id);
  }
}
