import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@trieagle/database';
import { ISSUE_MAX_PAGES, canEditIssue } from '@trieagle/shared';
import { TEMPLATE_CATEGORIES, familyFromPages, materializePage, variantSpecSchema, type MaterializedPage, type SourcePage, type TemplateCategory, type TextStyle } from '@trieagle/template-schema';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TemplatesService } from '../templates/templates.service.js';

type Tx = Prisma.TransactionClient;

/**
 * Page-by-page design control for an issue: give one page another design (also from a
 * different template or language), apply one design to every page, copy a page's layout,
 * reorder pages, and save the whole issue as a reusable design (which then needs Super
 * Admin approval like any other new design).
 */
@Injectable()
export class PageDesignService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly templates: TemplatesService,
  ) {}

  private async issue(id: string, u: AuthenticatedUser) {
    const n = await this.prisma.newspaper.findUnique({ where: { id }, include: { templateVersion: true } });
    if (!n) throw new NotFoundException();
    if (!canEditIssue(n.status, u.permissions)) throw new ConflictException({ message: 'This issue cannot be changed now.', code: 'ISSUE_LOCKED' });
    return n;
  }

  /** The current, approved version of a template in a language, usable for issues. */
  private async version(templateId: string, language: 'en' | 'hi') {
    const tv = await this.prisma.templateVersion.findFirst({ where: { templateId, language, isCurrent: true, template: { status: 'ACTIVE' } }, include: { pages: { orderBy: { pageIndex: 'asc' } } } });
    if (!tv) throw new BadRequestException({ message: `This design is not approved for use, or has no ${language === 'hi' ? 'Hindi' : 'English'} version`, code: 'INVALID_TEMPLATE' });
    return { tv, variant: variantSpecSchema.parse(tv.spec) };
  }

  /** Replaces one page's blocks with a materialised design page. Placed stories on that page are taken off it. */
  private async writePage(tx: Tx, page: { id: string; pageNumber: number; widthMm: number; heightMm: number }, m: MaterializedPage, pageTemplateId: string | null, language: 'en' | 'hi' | null) {
    if (Math.abs(m.widthMm - page.widthMm) > 0.5 || Math.abs(m.heightMm - page.heightMm) > 0.5)
      throw new BadRequestException({ message: `This design is ${m.widthMm} × ${m.heightMm} mm but the issue's pages are ${page.widthMm} × ${page.heightMm} mm. All pages of an issue must have the same size.`, code: 'TRIM_MISMATCH' });
    const ads = await tx.adPlacement.count({ where: { pageBlock: { pageId: page.id } } });
    if (ads) throw new ConflictException({ message: `Page ${page.pageNumber} carries a placed advertisement. Remove it before changing the page design.`, code: 'ADS_ON_PAGE' });
    await tx.pageBlock.updateMany({ where: { pageId: page.id }, data: { nextBlockId: null } });
    await tx.articlePlacement.deleteMany({ where: { pageBlock: { pageId: page.id } } });
    await tx.pageBlock.deleteMany({ where: { pageId: page.id } });
    await tx.newspaperPage.update({ where: { id: page.id }, data: { role: m.role, language, pageTemplateId, grid: m.grid as unknown as Prisma.InputJsonValue, background: m.background, revision: { increment: 1 } } });
    await tx.pageBlock.createMany({ data: m.blocks.map((b) => ({ id: b.id, pageId: page.id, type: b.type, name: b.name, xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm, zIndex: b.zIndex, isProtected: b.isProtected, protectedReason: b.protectedReason, style: b.style as unknown as Prisma.InputJsonValue, content: b.content as unknown as Prisma.InputJsonValue })) });
    for (const b of m.blocks.filter((x) => x.nextBlockId)) await tx.pageBlock.update({ where: { id: b.id }, data: { nextBlockId: b.nextBlockId } });
  }

  /** Front page must keep a visible masthead (the registered title). */
  private requireMasthead(pageNumber: number, m: MaterializedPage) {
    if (pageNumber === 1 && !m.blocks.some((b) => b.type === 'MASTHEAD')) throw new BadRequestException({ message: 'Page 1 must carry the masthead — choose a front-page design for it.', code: 'MASTHEAD_REQUIRED' });
  }

  async replacePage(id: string, pageNumber: number, dto: { templateId: string; language?: 'en' | 'hi'; pageIndex: number }, u: AuthenticatedUser) {
    const n = await this.issue(id, u);
    const language = dto.language ?? n.language;
    const { tv, variant } = await this.version(dto.templateId, language);
    const spec = variant.pages[dto.pageIndex];
    if (!spec) throw new BadRequestException({ message: 'That design has no such page', code: 'INVALID_PAGE' });
    const page = await this.prisma.newspaperPage.findUnique({ where: { newspaperId_pageNumber: { newspaperId: id, pageNumber } } });
    if (!page) throw new NotFoundException({ message: 'Page not found', code: 'PAGE_NOT_FOUND' });
    const m = materializePage(variant, spec);
    this.requireMasthead(pageNumber, m);
    const pageLang = (m.language ?? variant.language) as 'en' | 'hi';
    await this.prisma.$transaction(async (tx) => {
      await this.writePage(tx, page, m, tv.pages[dto.pageIndex]?.id ?? null, pageLang === n.language ? null : pageLang);
      if (n.status === 'DRAFT') await tx.newspaper.update({ where: { id }, data: { status: 'IN_DESIGN' } });
    });
    await this.audit.log({ action: 'issue.page.design', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { page: pageNumber, templateVersion: tv.id, pageIndex: dto.pageIndex, language: pageLang } });
    return { pageNumber, language: pageLang, templateVersionId: tv.id };
  }

  /** Applies one design to every page (front → front, inside pages cycle through the design's inside pages, last → back). */
  async applyDesign(id: string, dto: { templateId: string; language?: 'en' | 'hi' }, u: AuthenticatedUser) {
    const n = await this.issue(id, u);
    const language = dto.language ?? n.language;
    const { tv, variant } = await this.version(dto.templateId, language);
    const pages = await this.prisma.newspaperPage.findMany({ where: { newspaperId: id }, orderBy: { pageNumber: 'asc' } });
    const L = variant.pages.length;
    const pick = (i: number) => (L === 1 ? 0 : i === 0 ? 0 : i === pages.length - 1 ? L - 1 : 1 + ((i - 1) % Math.max(1, L - 2)));
    await this.prisma.$transaction(async (tx) => {
      for (const [i, page] of pages.entries()) {
        const idx = Math.min(pick(i), L - 1);
        const m = materializePage(variant, variant.pages[idx]!);
        this.requireMasthead(page.pageNumber, m);
        const pageLang = (m.language ?? variant.language) as 'en' | 'hi';
        await this.writePage(tx, page, m, tv.pages[idx]?.id ?? null, pageLang === n.language ? null : pageLang);
      }
      if (language === n.language) await tx.newspaper.update({ where: { id }, data: { templateVersionId: tv.id, ...(n.status === 'DRAFT' ? { status: 'IN_DESIGN' } : {}) } });
    }, { timeout: 60_000 });
    await this.audit.log({ action: 'issue.design.apply', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { templateVersion: tv.id, pages: pages.length } });
    return { pages: pages.length, templateVersionId: tv.id };
  }

  /** A page's design as a new materialised page: fixed texts kept, story content dropped, new block ids. */
  private designOf(src: Prisma.NewspaperPageGetPayload<{ include: { blocks: true } }>, to: number): MaterializedPage {
    const ids = new Map(src.blocks.map((b) => [b.id, crypto.randomUUID()]));
    const m: MaterializedPage = {
      role: to === 1 ? 'FRONT' : src.role === 'FRONT' ? 'INSIDE' : src.role,
      language: src.language,
      widthMm: src.widthMm,
      heightMm: src.heightMm,
      bleedMm: src.bleedMm,
      grid: src.grid as MaterializedPage['grid'],
      background: src.background,
      sectionLabel: null,
      blocks: src.blocks.map((b) => {
        const c = (b.content ?? {}) as Record<string, unknown>;
        const { text: _t, paragraphs: _p, articleVersion: _v, ...rest } = c;
        // Keep fixed texts (labels set in the design), drop story content.
        const keep = b.articleId ? rest : c;
        return { id: ids.get(b.id)!, type: b.type, name: b.name, xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm, zIndex: b.zIndex, isProtected: b.isProtected, protectedReason: b.protectedReason, style: b.style as MaterializedPage['blocks'][number]['style'], content: keep as MaterializedPage['blocks'][number]['content'], nextBlockId: b.nextBlockId ? (ids.get(b.nextBlockId) ?? null) : null };
      }),
    };
    return m;
  }

  /** Copies the layout of page `from` onto page `to` (design only — stories are not duplicated). */
  async copyPage(id: string, from: number, to: number, u: AuthenticatedUser) {
    const n = await this.issue(id, u);
    if (from === to) throw new BadRequestException({ message: 'Choose two different pages', code: 'SAME_PAGE' });
    const src = await this.prisma.newspaperPage.findUnique({ where: { newspaperId_pageNumber: { newspaperId: id, pageNumber: from } }, include: { blocks: true } });
    const dst = await this.prisma.newspaperPage.findUnique({ where: { newspaperId_pageNumber: { newspaperId: id, pageNumber: to } } });
    if (!src || !dst) throw new NotFoundException({ message: 'Page not found', code: 'PAGE_NOT_FOUND' });
    const m = this.designOf(src, to);
    if (to !== 1 && m.blocks.some((b) => b.type === 'MASTHEAD')) throw new BadRequestException({ message: 'The front-page masthead can only be on page 1', code: 'MASTHEAD_ONLY_FRONT' });
    this.requireMasthead(to, m);
    await this.prisma.$transaction(async (tx) => this.writePage(tx, dst, m, src.pageTemplateId, src.language));
    await this.audit.log({ action: 'issue.page.copy', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { from, to } });
    return { from, to, issue: n.id };
  }

  /**
   * Inserts a copy of page `n` right after it (design and fixed texts; stories are never placed twice).
   * Duplicating the front page gives an inside page without the masthead.
   */
  async duplicatePage(id: string, pageNumber: number, u: AuthenticatedUser) {
    const n = await this.issue(id, u);
    if (n.pageCount + 1 > ISSUE_MAX_PAGES) throw new BadRequestException({ message: `An issue can have up to ${ISSUE_MAX_PAGES} pages.`, code: 'PAGE_COUNT' });
    const src = await this.prisma.newspaperPage.findUnique({ where: { newspaperId_pageNumber: { newspaperId: id, pageNumber } }, include: { blocks: true } });
    if (!src) throw new NotFoundException({ message: 'Page not found', code: 'PAGE_NOT_FOUND' });
    const m = this.designOf(src, pageNumber + 1);
    m.blocks = m.blocks.filter((b) => b.type !== 'MASTHEAD');
    if (m.role === 'FRONT') m.role = 'INSIDE';
    await this.prisma.$transaction(async (tx) => {
      await tx.newspaperPage.updateMany({ where: { newspaperId: id, pageNumber: { gt: pageNumber } }, data: { pageNumber: { increment: 10_000 } } });
      await tx.newspaperPage.updateMany({ where: { newspaperId: id, pageNumber: { gt: 10_000 } }, data: { pageNumber: { decrement: 9_999 } } });
      const page = await tx.newspaperPage.create({ data: { newspaperId: id, pageNumber: pageNumber + 1, role: m.role === 'BACK' ? 'INSIDE' : m.role, language: src.language, label: src.label, pageTemplateId: src.pageTemplateId, widthMm: src.widthMm, heightMm: src.heightMm, bleedMm: src.bleedMm, grid: src.grid as Prisma.InputJsonValue, background: src.background } });
      if (m.blocks.length) await tx.pageBlock.createMany({ data: m.blocks.map((b) => ({ id: b.id, pageId: page.id, type: b.type, name: b.name, xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm, zIndex: b.zIndex, isProtected: b.isProtected, protectedReason: b.protectedReason, style: b.style as unknown as Prisma.InputJsonValue, content: b.content as unknown as Prisma.InputJsonValue })) });
      for (const b of m.blocks.filter((x) => x.nextBlockId && m.blocks.some((y) => y.id === x.nextBlockId))) await tx.pageBlock.update({ where: { id: b.id }, data: { nextBlockId: b.nextBlockId } });
      await tx.newspaper.update({ where: { id }, data: { pageCount: n.pageCount + 1, ...(n.status === 'DRAFT' ? { status: 'IN_DESIGN' } : {}) } });
      // The last page is the back page.
      const all = await tx.newspaperPage.findMany({ where: { newspaperId: id }, orderBy: { pageNumber: 'asc' }, select: { id: true, role: true } });
      for (const [i, p] of all.entries()) {
        const want = i === 0 ? 'FRONT' : i === all.length - 1 ? 'BACK' : p.role === 'FRONT' || p.role === 'BACK' ? 'INSIDE' : p.role;
        if (want !== p.role) await tx.newspaperPage.update({ where: { id: p.id }, data: { role: want as never } });
      }
    });
    await this.audit.log({ action: 'issue.page.duplicate', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { page: pageNumber } });
    return { pageCount: n.pageCount + 1, newPage: pageNumber + 1 };
  }

  /** Moves page `from` to position `to`; other pages shift. Page 1 must stay a front page with the masthead. */
  async movePage(id: string, from: number, to: number, u: AuthenticatedUser) {
    const n = await this.issue(id, u);
    if (from < 1 || to < 1 || from > n.pageCount || to > n.pageCount || from === to) throw new BadRequestException({ message: 'Choose valid page positions', code: 'INVALID_PAGE' });
    const pages = await this.prisma.newspaperPage.findMany({ where: { newspaperId: id }, orderBy: { pageNumber: 'asc' }, include: { blocks: { where: { type: 'MASTHEAD', isHidden: false }, select: { id: true } } } });
    const order = pages.map((p) => p.id);
    const [moved] = order.splice(from - 1, 1);
    order.splice(to - 1, 0, moved!);
    const first = pages.find((p) => p.id === order[0])!;
    if (!first.blocks.length) throw new BadRequestException({ message: 'Page 1 must be the front page with the masthead', code: 'MASTHEAD_REQUIRED' });
    if (pages.some((p) => p.id !== first.id && p.blocks.length)) throw new BadRequestException({ message: 'Only page 1 may carry the masthead', code: 'MASTHEAD_ONLY_FRONT' });
    await this.prisma.$transaction(async (tx) => {
      for (const [i, pid] of order.entries()) await tx.newspaperPage.update({ where: { id: pid }, data: { pageNumber: 10_000 + i } });
      for (const [i, pid] of order.entries()) await tx.newspaperPage.update({ where: { id: pid }, data: { pageNumber: i + 1, revision: { increment: 1 }, ...(i === order.length - 1 ? { role: 'BACK' } : i === 0 ? { role: 'FRONT' } : {}) } });
      const prevLast = pages[pages.length - 1]!.id;
      if (order[order.length - 1] !== prevLast) await tx.newspaperPage.update({ where: { id: prevLast }, data: { role: 'INSIDE' } });
      if (n.status === 'DRAFT') await tx.newspaper.update({ where: { id }, data: { status: 'IN_DESIGN' } });
    });
    await this.audit.log({ action: 'issue.page.move', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { from, to } });
    return { from, to };
  }

  /** Saves the whole issue (every page, its exact layout and styles) as a new reusable design. */
  async saveAsDesign(id: string, dto: { name: string; category?: string; description?: string }, u: AuthenticatedUser) {
    const n = await this.prisma.newspaper.findUnique({ where: { id }, include: { templateVersion: true, pages: { orderBy: { pageNumber: 'asc' }, include: { blocks: true } } } });
    if (!n) throw new NotFoundException();
    const variant = n.templateVersion ? variantSpecSchema.safeParse(n.templateVersion.spec).data : undefined;
    const category = (dto.category && (TEMPLATE_CATEGORIES as readonly string[]).includes(dto.category) && dto.category !== 'OFFICIAL_REFERENCE' ? dto.category : 'CUSTOM') as TemplateCategory;
    const first = n.pages[0]!;
    const g0 = first.grid as MaterializedPage['grid'];
    const pages: SourcePage[] = n.pages.map((p) => {
      const g = p.grid as MaterializedPage['grid'];
      const names = new Map(p.blocks.map((b) => [b.id, b.name]));
      return {
        role: p.role === 'INSIDE' ? undefined : (p.role as SourcePage['role']),
        language: p.language,
        columns: g.columns,
        gutterMm: g.gutterMm,
        background: p.background,
        blocks: p.blocks
          .filter((b) => !b.isHidden)
          .map((b) => {
            const c = (b.content ?? {}) as { props?: Record<string, unknown>; slot?: never; layer?: 'base' | 'overlay' };
            const s = (b.style ?? {}) as { key?: string | null; text?: TextStyle | null };
            return { type: b.type, name: b.name, xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm, zIndex: b.zIndex, isProtected: b.isProtected, style: s.text ? { key: s.key ?? null, text: s.text } : null, props: c.props ?? {}, slot: c.slot ?? null, layer: c.layer ?? 'base', next: b.nextBlockId ? (names.get(b.nextBlockId) ?? null) : null };
          }),
      };
    });
    const { family, notes } = familyFromPages({
      familyKey: 'TT-CUS-0000',
      name: dto.name.trim().slice(0, 120),
      category,
      description: dto.description?.trim() || `Saved from issue No. ${n.issueNumber} (${n.issueDate.toISOString().slice(0, 10)}).`,
      language: n.language,
      page: { trimWidthMm: first.widthMm, trimHeightMm: first.heightMm, bleedMm: first.bleedMm, margins: g0.margins },
      palette: variant?.palette ?? { ink: '#171717', muted: '#626262', accent: '#C60202', paper: '#FFFFFF', navy: '#011C34', blue: '#2459A8' },
      pages,
      styleTags: ['saved-issue'],
    });
    const res = await this.templates.installCustom(family, u, { clonedFromId: n.templateVersion?.templateId, changeNote: `Saved from issue ${n.id}` });
    await this.audit.log({ action: 'issue.save_as_design', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { templateId: res.id } });
    return { ...res, notes };
  }
}
