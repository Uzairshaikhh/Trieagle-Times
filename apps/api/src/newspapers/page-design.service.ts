import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@trieagle/database';
import { ISSUE_MAX_PAGES, canEditIssue } from '@trieagle/shared';
import { TEMPLATE_CATEGORIES, familyFromPages, materializePage, variantSpecSchema, type MaterializedPage, type SourcePage, type TemplateCategory, type TextStyle } from '@trieagle/template-schema';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TemplatesService } from '../templates/templates.service.js';
import { NewspapersService } from './newspapers.service.js';
import { ESSENTIAL_BLOCKS, bannerLayout, threadHead, withBanner } from './page-tools.js';

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const slotOf = (b: { content: unknown }) => obj(obj(b.content)['slot']);
/** What was on a page before its design changed (to put back on the new design). */
interface Carry {
  stories: { group: string; kind: string; priority: number; articleId: string | null; typed: Json[] | null; contFrom: string | null; contTo: Json | null }[];
  ads: { mediaId: string; props: Json; area: number }[];
}
export interface CarryReport {
  placed: number;
  continued: number;
  typed: number;
  ads: number;
  notPlaced: string[];
}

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
    private readonly papers: NewspapersService,
  ) {}

  /** Stories (placed, continued, typed) and own advertisements on a page, most important first. */
  private async snapshot(pageId: string): Promise<Carry> {
    const blocks = await this.prisma.pageBlock.findMany({ where: { pageId } });
    const groups = new Map<string, typeof blocks>();
    for (const b of blocks) {
      const g = slotOf(b)['group'];
      if (typeof g !== 'string' || slotOf(b)['kind'] === 'ad' || b.type === 'AD_ZONE') continue;
      groups.set(g, [...(groups.get(g) ?? []), b]);
    }
    const stories: Carry['stories'] = [];
    for (const [group, bs] of groups) {
      const head = threadHead(bs);
      const hc = obj(head?.content);
      const cont = obj(hc['continuation']);
      const articleId = bs.find((b) => b.articleId)?.articleId ?? null;
      const hasText = bs.some((b) => obj(b.content)['text'] || ((obj(b.content)['paragraphs'] as unknown[] | undefined)?.length ?? 0) > 0);
      if (!articleId && !hasText && !cont['fromBlockId']) continue;
      const priority = Math.min(...bs.map((b) => Number(slotOf(b)['priority'] ?? 9)));
      const kind = String(bs.map((b) => slotOf(b)['kind']).find((k) => k && k !== 'photo') ?? 'secondary');
      stories.push({
        group,
        kind,
        priority,
        articleId,
        typed: articleId ? null : bs.map((b) => ({ type: b.type, text: obj(b.content)['text'] ?? null, paragraphs: obj(b.content)['paragraphs'] ?? null, mediaId: b.mediaId })),
        contFrom: typeof cont['fromBlockId'] === 'string' ? (cont['fromBlockId'] as string) : null,
        contTo: cont['toBlockId'] ? cont : null,
      });
    }
    stories.sort((a, b) => a.priority - b.priority);
    const ads = blocks.filter((b) => b.type === 'AD_ZONE' && b.mediaId && !b.isHidden).map((b) => ({ mediaId: b.mediaId!, props: obj(obj(b.content)['props']), area: b.widthMm * b.heightMm })).sort((a, b) => b.area - a.area);
    return { stories, ads };
  }

  /**
   * Puts a page's stories back after its design changed: stories into the new story spaces in
   * order of importance (lead into the lead space), continued stories keep their jump links,
   * typed stories (briefs, opinion…) into spaces of the same kind, own advertisements into the
   * new advertisement spaces (largest first). What finds no space is reported, never lost
   * (stories stay available to place).
   */
  private async putBack(issueId: string, pageNumber: number, carry: Carry, u: AuthenticatedUser): Promise<CarryReport> {
    const report: CarryReport = { placed: 0, continued: 0, typed: 0, ads: 0, notPlaced: [] };
    const page = await this.prisma.newspaperPage.findUniqueOrThrow({ where: { newspaperId_pageNumber: { newspaperId: issueId, pageNumber } }, include: { blocks: true } });
    const groups = new Map<string, typeof page.blocks>();
    for (const b of page.blocks) {
      const g = slotOf(b)['group'];
      if (typeof g !== 'string' || slotOf(b)['kind'] === 'ad' || b.type === 'AD_ZONE') continue;
      groups.set(g, [...(groups.get(g) ?? []), b]);
    }
    const spaces = [...groups.entries()]
      .filter(([, bs]) => bs.some((b) => b.type === 'TEXT_FLOW') && !bs.some((b) => b.isProtected || b.isLocked))
      .map(([name, bs]) => ({ name, bs, kind: String(bs.map((b) => slotOf(b)['kind']).find((k) => k && k !== 'photo') ?? 'secondary'), priority: Math.min(...bs.map((b) => Number(slotOf(b)['priority'] ?? 9))), area: bs.reduce((a, b) => a + b.widthMm * b.heightMm, 0) }))
      .sort((a, b) => a.priority - b.priority || b.area - a.area);
    const used = new Set<string>();
    const STORY = new Set(['lead', 'secondary', 'story', 'tertiary']);
    const take = (kind: string) => {
      const same = spaces.find((s) => !used.has(s.name) && s.kind === kind);
      const story = STORY.has(kind) ? spaces.find((s) => !used.has(s.name) && STORY.has(s.kind)) : null;
      const sp = same ?? story ?? null;
      if (sp) used.add(sp.name);
      return sp;
    };
    const headline = async (id: string | null) => (id ? ((await this.prisma.article.findUnique({ where: { id }, select: { headline: true } }))?.headline ?? id) : 'a story typed on the page');
    for (const st of carry.stories) {
      const sp = take(st.kind);
      if (!sp) {
        report.notPlaced.push(await headline(st.articleId));
        continue;
      }
      const head = threadHead(sp.bs);
      if (st.contFrom) {
        // The rest of a story from an earlier page: this space becomes its continuation.
        const src = await this.prisma.pageBlock.findUnique({ where: { id: st.contFrom } });
        if (!src || !head) {
          report.notPlaced.push(await headline(st.articleId));
          continue;
        }
        const sc = obj(src.content);
        const headText = sp.bs.find((b) => b.type === 'HEADLINE');
        const srcHead = await this.prisma.pageBlock.findFirst({ where: { pageId: src.pageId, type: 'HEADLINE', content: { path: ['slot', 'group'], equals: slotOf(src)['group'] as string } } });
        await this.prisma.$transaction(async (tx) => {
          await tx.pageBlock.update({ where: { id: src.id }, data: { content: { ...sc, continuation: { ...obj(sc['continuation']), toBlockId: head.id } } as Prisma.InputJsonValue } });
          for (const b of sp.bs) {
            const c = obj(b.content);
            await tx.pageBlock.update({ where: { id: b.id }, data: { articleId: st.articleId, ...(b.type === 'IMAGE' ? { mediaId: null } : {}), content: { ...c, ...(b.id === head.id ? { continuation: { fromBlockId: src.id } } : {}), ...(b.id === headText?.id ? { text: obj(srcHead?.content)['text'] ?? null } : {}) } as Prisma.InputJsonValue } });
            if (st.articleId) await tx.articlePlacement.create({ data: { newspaperId: issueId, articleId: st.articleId, pageBlockId: b.id, continuationOrder: 1, placedById: u.id } });
          }
          await tx.newspaperPage.update({ where: { id: page.id }, data: { revision: { increment: 1 } } });
        });
        report.continued++;
        continue;
      }
      if (st.articleId) {
        const rev = (await this.prisma.newspaperPage.findUniqueOrThrow({ where: { id: page.id }, select: { revision: true } })).revision;
        try {
          await this.papers.place(issueId, pageNumber, sp.name, st.articleId, rev, u);
        } catch {
          used.delete(sp.name);
          report.notPlaced.push(await headline(st.articleId));
          continue;
        }
        // A story that continued to a later page keeps its jump: the new first part points there.
        if (st.contTo && head) {
          const to = String(st.contTo['toBlockId']);
          const target = await this.prisma.pageBlock.findUnique({ where: { id: to } });
          const fresh = await this.prisma.pageBlock.findUniqueOrThrow({ where: { id: head.id } });
          if (target) {
            await this.prisma.pageBlock.update({ where: { id: head.id }, data: { content: { ...obj(fresh.content), continuation: { toBlockId: to, split: st.contTo['split'] ?? null } } as Prisma.InputJsonValue } });
            await this.prisma.pageBlock.update({ where: { id: to }, data: { content: { ...obj(target.content), continuation: { ...obj(obj(target.content)['continuation']), fromBlockId: head.id } } as Prisma.InputJsonValue } });
          }
        }
        report.placed++;
        continue;
      }
      // Typed on the page: same texts into the same kinds of blocks.
      const typed = st.typed ?? [];
      await this.prisma.$transaction(async (tx) => {
        for (const type of [...new Set(typed.map((t) => String(t['type'])))]) {
          const from = typed.filter((t) => t['type'] === type);
          const to = type === 'TEXT_FLOW' ? (head ? [head] : []) : sp.bs.filter((b) => b.type === type);
          const src = type === 'TEXT_FLOW' ? from.filter((t) => Array.isArray(t['paragraphs']) && (t['paragraphs'] as unknown[]).length) : from;
          for (const [i, b] of to.entries()) {
            const t = src[i];
            if (!t) continue;
            const c = obj(b.content);
            await tx.pageBlock.update({ where: { id: b.id }, data: { ...(type === 'IMAGE' && t['mediaId'] ? { mediaId: String(t['mediaId']) } : {}), content: { ...c, ...(t['text'] != null ? { text: t['text'] } : {}), ...(t['paragraphs'] != null ? { paragraphs: t['paragraphs'] } : {}) } as Prisma.InputJsonValue } });
          }
        }
        await tx.newspaperPage.update({ where: { id: page.id }, data: { revision: { increment: 1 } } });
      });
      report.typed++;
    }
    // Own advertisements (not bookings) into the new advertisement spaces, largest first.
    const adZones = page.blocks.filter((b) => b.type === 'AD_ZONE' && !b.mediaId && !b.isHidden).sort((a, b) => b.widthMm * b.heightMm - a.widthMm * a.heightMm);
    for (const [i, ad] of carry.ads.entries()) {
      const z = adZones[i];
      if (!z) break;
      await this.prisma.pageBlock.update({ where: { id: z.id }, data: { mediaId: ad.mediaId, content: { ...obj(z.content), props: { ...obj(obj(z.content)['props']), ...ad.props } } as Prisma.InputJsonValue } });
      report.ads++;
    }
    return report;
  }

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
  private async writePage(tx: Tx, page: { id: string; pageNumber: number; widthMm: number; heightMm: number }, m0: MaterializedPage, pageTemplateId: string | null, language: 'en' | 'hi' | null, resize = false) {
    const m = withBanner(m0);
    const otherSize = Math.abs(m.widthMm - page.widthMm) > 0.5 || Math.abs(m.heightMm - page.heightMm) > 0.5;
    if (otherSize && !resize)
      throw new BadRequestException({ message: `This design is ${m.widthMm} × ${m.heightMm} mm but the issue's pages are ${page.widthMm} × ${page.heightMm} mm. All pages of an issue must have the same size — use “Apply to all pages” to give the whole issue the new size.`, code: 'TRIM_MISMATCH' });
    const ads = await tx.adPlacement.count({ where: { pageBlock: { pageId: page.id } } });
    if (ads) throw new ConflictException({ message: `Page ${page.pageNumber} carries a placed advertisement. Remove it before changing the page design.`, code: 'ADS_ON_PAGE' });
    await tx.pageBlock.updateMany({ where: { pageId: page.id }, data: { nextBlockId: null } });
    await tx.articlePlacement.deleteMany({ where: { pageBlock: { pageId: page.id } } });
    await tx.pageBlock.deleteMany({ where: { pageId: page.id } });
    await tx.newspaperPage.update({ where: { id: page.id }, data: { role: m.role, language, pageTemplateId, grid: m.grid as unknown as Prisma.InputJsonValue, background: m.background, ...(otherSize ? { widthMm: m.widthMm, heightMm: m.heightMm, bleedMm: m.bleedMm } : {}), revision: { increment: 1 } } });
    await tx.pageBlock.createMany({ data: m.blocks.map((b) => ({ id: b.id, pageId: page.id, type: b.type, name: b.name, xMm: b.xMm, yMm: b.yMm, widthMm: b.widthMm, heightMm: b.heightMm, zIndex: b.zIndex, isProtected: b.isProtected, protectedReason: b.protectedReason, style: b.style as unknown as Prisma.InputJsonValue, content: b.content as unknown as Prisma.InputJsonValue })) });
    for (const b of m.blocks.filter((x) => x.nextBlockId)) await tx.pageBlock.update({ where: { id: b.id }, data: { nextBlockId: b.nextBlockId } });
  }

  /**
   * Empties a page so it can be designed by hand: every element goes except the masthead, page strip,
   * imprint and corrections box. Stories on it are taken off (they stay available to place); Auto mode
   * is switched off for the page. A page holding a booked advertisement is refused.
   */
  async blankOut(id: string, pageNumber: number, u: AuthenticatedUser) {
    const n = await this.issue(id, u);
    const page = await this.prisma.newspaperPage.findUnique({ where: { newspaperId_pageNumber: { newspaperId: id, pageNumber } }, include: { blocks: { include: { adPlacement: true } } } });
    if (!page) throw new NotFoundException({ message: 'Page not found', code: 'PAGE_NOT_FOUND' });
    if (page.blocks.some((b) => b.adPlacement)) throw new ConflictException({ message: `Page ${pageNumber} carries a booked advertisement. Remove the booking first.`, code: 'ADS_ON_PAGE' });
    const gone = page.blocks.filter((b) => !ESSENTIAL_BLOCKS.has(b.type));
    const stories = new Set(gone.map((b) => b.articleId).filter(Boolean)).size;
    await this.prisma.$transaction(async (tx) => {
      const ids = gone.map((b) => b.id);
      // Links from other pages into this one (continued stories) are cut; their jump lines go with them.
      await tx.pageBlock.updateMany({ where: { OR: [{ id: { in: ids } }, { nextBlockId: { in: ids } }] }, data: { nextBlockId: null } });
      // Jump lines elsewhere in the issue that point to or from the removed frames are removed too.
      const idSet = new Set(ids);
      const others = await tx.pageBlock.findMany({ where: { page: { newspaperId: id }, id: { notIn: ids }, type: 'TEXT_FLOW' }, select: { id: true, pageId: true, content: true } });
      const touched = new Set<string>();
      for (const o of others) {
        const c = obj(o.content);
        const cont = obj(c['continuation']);
        if (!idSet.has(String(cont['toBlockId'] ?? '')) && !idSet.has(String(cont['fromBlockId'] ?? ''))) continue;
        const { continuation: _drop, ...rest } = c;
        void _drop;
        await tx.pageBlock.update({ where: { id: o.id }, data: { content: rest as Prisma.InputJsonValue } });
        touched.add(o.pageId);
      }
      for (const pid of touched) await tx.newspaperPage.update({ where: { id: pid }, data: { revision: { increment: 1 } } });
      await tx.articlePlacement.deleteMany({ where: { pageBlockId: { in: ids } } });
      await tx.pageBlock.deleteMany({ where: { id: { in: ids } } });
      await tx.newspaperPage.update({ where: { id: page.id }, data: { autoLayout: false, revision: { increment: 1 } } });
      if (n.status === 'DRAFT') await tx.newspaper.update({ where: { id }, data: { status: 'IN_DESIGN' } });
    });
    await this.audit.log({ action: 'issue.page.blank', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { page: pageNumber, removed: gone.length, stories } });
    return { pageNumber, removed: gone.length, storiesTakenOff: stories, kept: page.blocks.filter((b) => ESSENTIAL_BLOCKS.has(b.type)).map((b) => b.type) };
  }

  /**
   * Gives an existing issue's front page the publisher's masthead banner: the masthead takes the banner's
   * height and everything below moves down in proportion (stories refit; type is never shrunk).
   */
  async applyBanner(id: string, u: AuthenticatedUser) {
    await this.issue(id, u);
    const page = await this.prisma.newspaperPage.findUnique({ where: { newspaperId_pageNumber: { newspaperId: id, pageNumber: 1 } }, include: { blocks: true } });
    if (!page) throw new NotFoundException({ message: 'Page 1 not found', code: 'PAGE_NOT_FOUND' });
    const grid = obj(page.grid) as { margins?: { bottom?: number } };
    const map = bannerLayout(page.blocks, { heightMm: page.heightMm, margins: { bottom: Number(grid.margins?.bottom ?? 12) } });
    if (!map) return { changed: false, message: page.blocks.some((b) => b.type === 'MASTHEAD') ? 'Page 1 already has the masthead banner.' : 'Page 1 has no masthead.' };
    await this.prisma.$transaction(async (tx) => {
      for (const [bid, r] of map) await tx.pageBlock.update({ where: { id: bid }, data: r });
      await tx.newspaperPage.update({ where: { id: page.id }, data: { revision: { increment: 1 } } });
    });
    await this.audit.log({ action: 'issue.masthead.banner', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { moved: map.size } });
    return { changed: true, message: 'Page 1 now has the masthead banner; the rest of the page moved down to make room. Open page 1 so Auto mode refits its stories.' };
  }

  /** Front page must keep a visible masthead (the registered title). */
  private requireMasthead(pageNumber: number, m: MaterializedPage) {
    if (pageNumber === 1 && !m.blocks.some((b) => b.type === 'MASTHEAD')) throw new BadRequestException({ message: 'Page 1 must carry the masthead — choose a front-page design for it.', code: 'MASTHEAD_REQUIRED' });
  }

  async replacePage(id: string, pageNumber: number, dto: { templateId: string; language?: 'en' | 'hi'; pageIndex: number; keepStories?: boolean }, u: AuthenticatedUser) {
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
    const carry = dto.keepStories ? await this.snapshot(page.id) : null;
    await this.prisma.$transaction(async (tx) => {
      await this.writePage(tx, page, m, tv.pages[dto.pageIndex]?.id ?? null, pageLang === n.language ? null : pageLang);
      if (n.status === 'DRAFT') await tx.newspaper.update({ where: { id }, data: { status: 'IN_DESIGN' } });
    });
    const kept = carry ? await this.putBack(id, pageNumber, carry, u) : null;
    await this.audit.log({ action: 'issue.page.design', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { page: pageNumber, templateVersion: tv.id, pageIndex: dto.pageIndex, language: pageLang } });
    return { pageNumber, language: pageLang, templateVersionId: tv.id, kept };
  }

  /** Applies one design to every page (front → front, inside pages cycle through the design's inside pages, last → back). */
  async applyDesign(id: string, dto: { templateId: string; language?: 'en' | 'hi'; keepStories?: boolean }, u: AuthenticatedUser) {
    const n = await this.issue(id, u);
    const language = dto.language ?? n.language;
    const { tv, variant } = await this.version(dto.templateId, language);
    const pages = await this.prisma.newspaperPage.findMany({ where: { newspaperId: id }, orderBy: { pageNumber: 'asc' } });
    const L = variant.pages.length;
    const pick = (i: number) => (L === 1 ? 0 : i === 0 ? 0 : i === pages.length - 1 ? L - 1 : 1 + ((i - 1) % Math.max(1, L - 2)));
    // Every page gets the design, so the issue may take the design's page size (e.g. a new trim).
    // Checked for all pages first, so a refusal never leaves pages of two sizes.
    for (const [i, page] of pages.entries()) this.requireMasthead(page.pageNumber, materializePage(variant, variant.pages[Math.min(pick(i), L - 1)]!));
    const booked = await this.prisma.adPlacement.findFirst({ where: { pageBlock: { page: { newspaperId: id } } }, select: { pageBlock: { select: { page: { select: { pageNumber: true } } } } } });
    if (booked) throw new ConflictException({ message: `Page ${booked.pageBlock.page.pageNumber} carries a placed advertisement. Remove it before changing the page design.`, code: 'ADS_ON_PAGE' });
    if (dto.keepStories) {
      // One page at a time, in order: each page is read just before it changes, so a story
      // continued from an earlier page finds that page's new first part.
      const kept: CarryReport = { placed: 0, continued: 0, typed: 0, ads: 0, notPlaced: [] };
      for (const [i, page] of pages.entries()) {
        const idx = Math.min(pick(i), L - 1);
        const m = materializePage(variant, variant.pages[idx]!);
        this.requireMasthead(page.pageNumber, m);
        const pageLang = (m.language ?? variant.language) as 'en' | 'hi';
        const carry = await this.snapshot(page.id);
        await this.prisma.$transaction(async (tx) => this.writePage(tx, page, m, tv.pages[idx]?.id ?? null, pageLang === n.language ? null : pageLang, true), { timeout: 60_000 });
        const r = await this.putBack(id, page.pageNumber, carry, u);
        kept.placed += r.placed;
        kept.continued += r.continued;
        kept.typed += r.typed;
        kept.ads += r.ads;
        kept.notPlaced.push(...r.notPlaced);
      }
      if (language === n.language) await this.prisma.newspaper.update({ where: { id }, data: { templateVersionId: tv.id, ...(n.status === 'DRAFT' ? { status: 'IN_DESIGN' } : {}) } });
      await this.audit.log({ action: 'issue.design.apply', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { templateVersion: tv.id, pages: pages.length, kept: { ...kept } } });
      return { pages: pages.length, templateVersionId: tv.id, kept };
    }
    await this.prisma.$transaction(async (tx) => {
      for (const [i, page] of pages.entries()) {
        const idx = Math.min(pick(i), L - 1);
        const m = materializePage(variant, variant.pages[idx]!);
        this.requireMasthead(page.pageNumber, m);
        const pageLang = (m.language ?? variant.language) as 'en' | 'hi';
        await this.writePage(tx, page, m, tv.pages[idx]?.id ?? null, pageLang === n.language ? null : pageLang, true);
      }
      if (language === n.language) await tx.newspaper.update({ where: { id }, data: { templateVersionId: tv.id, ...(n.status === 'DRAFT' ? { status: 'IN_DESIGN' } : {}) } });
    }, { timeout: 60_000 });
    await this.audit.log({ action: 'issue.design.apply', actorId: u.id, entityType: 'Newspaper', entityId: id, metadata: { templateVersion: tv.id, pages: pages.length } });
    return { pages: pages.length, templateVersionId: tv.id, kept: null };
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
