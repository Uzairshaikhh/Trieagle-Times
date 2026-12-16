import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@trieagle/database';
import { engineConfig, hindiVersionFor, languageDef, translateFields, translationSettings, type Para, type TFields } from '@trieagle/database';
import { runBrowserTask } from '@trieagle/pdf-engine';
import { variantSpecSchema, type VariantSpec } from '@trieagle/template-schema';
import { bodyToParagraphs } from '@trieagle/validation';
import { ENV, type Env } from '../config/env.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RbacService } from '../rbac/rbac.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { signLayoutToken } from '../common/layout-token.js';
import { IssueWorkflowService } from './issue-workflow.service.js';

const PLACEABLE = ['APPROVED', 'SCHEDULED', 'PUBLISHED'];
/** Latin design faces → the Devanagari faces used when a Hindi design has no style of that name. */
const DEVANAGARI: Record<string, string> = { 'Source Serif 4': 'Noto Serif Devanagari', Merriweather: 'Noto Serif Devanagari', 'Playfair Display': 'Noto Serif Devanagari', Inter: 'Noto Sans Devanagari', Anton: 'Mukta', Arimo: 'Mukta' };
/** Props written by the automatic layout for the English text (sizes, fonts): not carried over. */
const ENGLISH_FIT_PROPS = ['autoApplied', 'autoStyle', 'autoBaseStyle', 'autoColumns'];

/**
 * Newspaper strips written as "VOL. 1 | ISSUE 2 | MUMBAI | 1–15 DECEMBER 2026 | PRICE ₹5/-":
 * each part in the paper's own Hindi (वर्ष, अंक, पृष्ठ, मूल्य, months, cities, frequency), not a
 * machine translation of the whole line. Parts it does not know go to the engine one by one.
 */
const MONTHS_HI: Record<string, string> = { january: 'जनवरी', february: 'फ़रवरी', march: 'मार्च', april: 'अप्रैल', may: 'मई', june: 'जून', july: 'जुलाई', august: 'अगस्त', september: 'सितंबर', october: 'अक्टूबर', november: 'नवंबर', december: 'दिसंबर' };
const WORDS_HI: Record<string, string> = { mumbai: 'मुंबई', pune: 'पुणे', thane: 'ठाणे', delhi: 'दिल्ली', 'new delhi': 'नई दिल्ली', nagpur: 'नागपुर', nashik: 'नासिक', kalyan: 'कल्याण', 'navi mumbai': 'नवी मुंबई', maharashtra: 'महाराष्ट्र', india: 'भारत', daily: 'दैनिक', weekly: 'साप्ताहिक', fortnightly: 'पाक्षिक', monthly: 'मासिक', 'special edition': 'विशेष संस्करण' };
export function stripPart(part: string): string | null {
  const t = part.trim();
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^VOL(?:UME)?\.?\s*([\dIVXLC]+)$/i))) return `वर्ष ${m[1]}`;
  if ((m = t.match(/^(?:ISSUE|NO)\.?\s*(\d+)$/i))) return `अंक ${m[1]}`;
  if ((m = t.match(/^PAGES?\s*(\d+)$/i))) return `पृष्ठ ${m[1]}`;
  if ((m = t.match(/^(\d+)\s*PAGES$/i))) return `${m[1]} पृष्ठ`;
  if ((m = t.match(/^PRICE\s*:?\s*(.+)$/i))) return `मूल्य ${m[1]}`;
  if ((m = t.match(/^([\d\s–-]+)\s+([A-Za-z]+)\s+(\d{4})$/)) && MONTHS_HI[m[2]!.toLowerCase()]) return `${m[1]!.trim()} ${MONTHS_HI[m[2]!.toLowerCase()]} ${m[3]}`;
  if (WORDS_HI[t.toLowerCase()]) return WORDS_HI[t.toLowerCase()]!;
  if (/^[\d₹.,/\-–\s]+$/.test(t)) return t;
  return null;
}
const isStrip = (t: string) => t.split('|').length >= 3 && t.length < 300;

interface LayoutReport {
  pages: number;
  continued: string[];
  problems: { page: number; message: string; block?: string }[];
  errors?: string[];
}
type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});

/**
 * Automatic Hindi edition of a published English issue: the same pages and design (its Hindi
 * variant), each story replaced by its Hindi version (or machine-translated when there is none),
 * text typed on the page translated, then fitted page by page in the server's own browser
 * (stories tightened within limits and continued where Hindi runs longer) and published with
 * the normal checks. If anything needs a person, it stays a draft and the Super Admin is told.
 */
@Injectable()
export class HindiIssueService {
  private readonly log = new Logger('HindiIssue');
  private readonly running = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rbac: RbacService,
    private readonly notifications: NotificationsService,
    @Inject(forwardRef(() => IssueWorkflowService)) private readonly workflow: IssueWorkflowService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Starts the automatic Hindi edition in the background (never delays or fails the English publish). */
  start(englishId: string, opts: { force?: boolean } = {}) {
    setImmediate(() => void this.run(englishId, opts).catch((e: Error) => this.log.error(`Hindi edition of ${englishId}: ${e.message}`)));
  }

  async status(englishId: string) {
    const hi = await this.prisma.newspaper.findUnique({ where: { autoSourceId: englishId }, select: { id: true, status: true, autoState: true, autoNote: true, issueNumber: true, pageCount: true, updatedAt: true } });
    return { building: this.running.has(englishId), hindi: hi };
  }

  /** Whether automatic Hindi is on (the same switch as automatic Hindi stories) and the engine is set up. */
  private async enabled() {
    const s = await translationSettings(this.prisma as never);
    return s.autoHindi.enabled && s.engines.INDICTRANS2.enabled;
  }

  async run(englishId: string, opts: { force?: boolean } = {}): Promise<void> {
    if (this.running.has(englishId)) return;
    this.running.add(englishId);
    let hiId: string | null = null;
    try {
      const en = await this.prisma.newspaper.findUnique({ where: { id: englishId }, include: { edition: true } });
      if (!en || en.language !== 'en' || en.status !== 'PUBLISHED') return;
      if (!opts.force && !(await this.enabled())) return;
      const old = await this.prisma.newspaper.findUnique({ where: { autoSourceId: en.id } });
      if (old?.status === 'PUBLISHED' || old?.status === 'ARCHIVED') return;
      // A previous attempt that was not published is replaced (it was never seen by readers).
      if (old) await this.prisma.newspaper.delete({ where: { id: old.id } });
      const actor = await this.actorFor(en.approvedById ?? en.createdById);
      hiId = await this.build(en.id, actor);
      await this.state(hiId, 'LAYOUT', 'Fitting the Hindi pages…');
      const report = await this.layout(hiId, actor);
      if (report.problems.length || report.errors?.length) {
        const list = [...report.problems.map((p) => `p. ${p.page}: ${p.message}`), ...(report.errors ?? [])];
        return await this.attention(hiId, en.issueNumber, `The Hindi pages need a person: ${list.slice(0, 5).join(' · ')}`);
      }
      try {
        await this.workflow.transition(hiId, 'approve_publish', `Automatic Hindi edition of English issue No. ${en.issueNumber}`, [], actor);
      } catch (e) {
        const body = (e as { response?: { message?: string; details?: { message: string; page?: number }[] } }).response;
        const details = body?.details?.map((d) => `${d.page ? `p. ${d.page}: ` : ''}${d.message}`) ?? [];
        return await this.attention(hiId, en.issueNumber, `${body?.message ?? (e as Error).message}${details.length ? ` ${details.slice(0, 5).join(' · ')}` : ''}`);
      }
      await this.state(hiId, 'PUBLISHED', `Published automatically${report.continued.length ? `; continued: ${report.continued.join(', ')}` : ''}.`);
      await this.audit.log({ action: 'issue.hindi.auto', actorId: actor.id, entityType: 'Newspaper', entityId: hiId, metadata: { source: en.id, pages: report.pages, continued: report.continued } });
    } catch (e) {
      if (hiId) await this.attention(hiId, null, `The automatic Hindi edition stopped: ${(e as Error).message}`);
      else throw e;
    } finally {
      this.running.delete(englishId);
    }
  }

  private async state(id: string, autoState: string, autoNote: string) {
    await this.prisma.newspaper.update({ where: { id }, data: { autoState, autoNote: autoNote.slice(0, 2000) } });
  }

  private async attention(id: string, issueNumber: number | null, note: string) {
    await this.state(id, 'NEEDS_ATTENTION', note);
    await this.notifications.toPermission('issues.approve', { type: 'issue', title: `Hindi edition${issueNumber ? ` of No. ${issueNumber}` : ''} needs attention`, body: note.slice(0, 300), link: `/issues/${id}` });
  }

  /** The person who published the English issue, with their permissions (two-factor already done when they published). */
  private async actorFor(userId: string): Promise<AuthenticatedUser> {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, email: true, displayName: true, mfaEnabled: true } });
    const a = await this.rbac.getAuthorization(u.id);
    return { id: u.id, email: u.email, displayName: u.displayName, sessionId: 'auto-hindi', mfaVerified: true, mfaEnabled: u.mfaEnabled, requiresMfa: false, mustChangePassword: false, roles: a.roles, permissions: a.permissions };
  }

  // ── 1. Copy the issue into Hindi ──
  private async build(englishId: string, actor: AuthenticatedUser): Promise<string> {
    const en = await this.prisma.newspaper.findUniqueOrThrow({ where: { id: englishId }, include: { edition: true, publication: true, templateVersion: true } });
    const pub = (await this.prisma.publication.findFirst({ where: { language: 'hi', frequency: en.frequency } })) ?? (await this.prisma.publication.findFirst({ where: { language: 'hi' } }));
    if (!pub) throw new Error('There is no Hindi publication. Add one in Settings → Publications.');
    const edition =
      (await this.prisma.edition.findFirst({ where: { publicationId: pub.id, slug: en.edition.slug } })) ??
      (await this.prisma.edition.create({ data: { publicationId: pub.id, slug: en.edition.slug, name: en.edition.name, type: en.edition.type, city: en.edition.city, region: en.edition.region, state: en.edition.state, isActive: true, sortOrder: en.edition.sortOrder } }));
    const hiVersionOf = async (templateId: string) => this.prisma.templateVersion.findFirst({ where: { templateId, language: 'hi', isCurrent: true }, include: { pages: true } });
    const issueTv = en.templateVersion ? await hiVersionOf(en.templateVersion.templateId) : null;
    if (en.templateVersion && !issueTv) throw new Error('The design of the English issue has no Hindi version.');
    const taken = await this.prisma.newspaper.findUnique({ where: { editionId_issueNumber: { editionId: edition.id, issueNumber: en.issueNumber } } });
    const issueNumber = taken ? ((await this.prisma.newspaper.aggregate({ where: { editionId: edition.id }, _max: { issueNumber: true } }))._max.issueNumber ?? 0) + 1 : en.issueNumber;

    const pages = await this.prisma.newspaperPage.findMany({ where: { newspaperId: en.id }, orderBy: { pageNumber: 'asc' }, include: { blocks: true, pageTemplate: { include: { templateVersion: true } } } });

    // Hindi design page and styles for every English page.
    const variantCache = new Map<string, { tv: Awaited<ReturnType<typeof hiVersionOf>>; spec: VariantSpec | null }>();
    const hiFor = async (templateId: string | null | undefined) => {
      if (!templateId) return { tv: issueTv, spec: issueTv ? (variantSpecSchema.safeParse(issueTv.spec).data ?? null) : null };
      if (!variantCache.has(templateId)) {
        const tv = await hiVersionOf(templateId);
        variantCache.set(templateId, { tv, spec: tv ? (variantSpecSchema.safeParse(tv.spec).data ?? null) : null });
      }
      return variantCache.get(templateId)!;
    };

    // Stories: their Hindi versions (same story group), when approved or later.
    const articleIds = [...new Set(pages.flatMap((p) => p.blocks.map((b) => b.articleId).filter((x): x is string => Boolean(x))))];
    const enArts = await this.prisma.article.findMany({ where: { id: { in: articleIds } }, select: { id: true, storyGroupId: true, category: { select: { slug: true, translations: { select: { language: true, name: true } } } } } });
    const hiSection = new Map(enArts.map((a) => [a.id, a.category.translations.find((t) => t.language === 'hi')?.name ?? null]));
    // Stories without a Hindi version yet (e.g. only in print) get one (approved, not on the website),
    // so every Hindi page is made of real stories the composer can arrange.
    const withGroup = new Set<string>();
    for (const a of enArts) {
      try {
        if (await hindiVersionFor(this.prisma as never, a.id)) withGroup.add(a.id);
      } catch (e) {
        this.log.warn(`No Hindi version for story ${a.id}: ${(e as Error).message}`);
      }
    }
    const groups = await this.prisma.article.findMany({ where: { id: { in: [...withGroup] } }, select: { id: true, storyGroupId: true } });
    for (const g of groups) {
      const a = enArts.find((x) => x.id === g.id);
      if (a) a.storyGroupId = g.storyGroupId;
    }
    const hiArts = await this.prisma.article.findMany({
      where: { language: 'hi', status: { in: PLACEABLE as never[] }, storyGroupId: { in: enArts.map((a) => a.storyGroupId).filter((x): x is string => Boolean(x)) } },
      include: { category: { include: { translations: true } }, reporter: true },
      orderBy: { updatedAt: 'desc' },
    });
    const hiOf = new Map<string, (typeof hiArts)[number]>();
    for (const a of enArts) {
      const h = hiArts.find((x) => x.storyGroupId && x.storyGroupId === a.storyGroupId);
      if (h) hiOf.set(a.id, h);
    }

    // Everything else that is text gets machine-translated in one batch.
    const fields: TFields = {};
    const ask = (key: string, v: string | Para[] | null | undefined) => {
      if (typeof v === 'string' && isStrip(v)) return askStrip(key, v);
      if (typeof v === 'string' ? v.trim() : Array.isArray(v) && v.some((p) => p.text?.trim())) fields[key] = v as string | Para[];
    };
    // Strips: known parts now, the rest translated one by one, put back together after translation.
    const strips = new Map<string, (string | { key: string })[]>();
    const askStrip = (key: string, v: string) => {
      strips.set(key, v.split('|').map((part, i) => {
        const known = stripPart(part);
        if (known !== null || !part.trim()) return known ?? '';
        fields[`${key}~${i}`] = part.trim();
        return { key: `${key}~${i}` };
      }));
    };

    type Plan = { id: string; src: (typeof pages)[number]['blocks'][number]; content: Json; style: Json; articleId: string | null; mediaId: string | null };
    const plan: { page: (typeof pages)[number]; hiPageTemplateId: string | null; blocks: Plan[] }[] = [];
    const idMap = new Map<string, string>();
    for (const p of pages) for (const b of p.blocks) idMap.set(b.id, randomUUID());

    for (const p of pages) {
      const tplId = p.pageTemplate?.templateVersion.templateId ?? null;
      const { tv, spec } = await hiFor(tplId);
      const hiPage = p.pageTemplate && tv ? (tv.pages.find((x) => x.pageIndex === p.pageTemplate!.pageIndex) ?? null) : null;
      const typo = (spec?.typography ?? {}) as Record<string, Json>;
      const blocks: Plan[] = [];
      for (const b of p.blocks) {
        const c = obj(b.content);
        const props = { ...obj(c['props']) };
        for (const k of ENGLISH_FIT_PROPS) delete props[k];
        const content: Json = { ...c, props };
        // Continuations are made again for the Hindi text (it is longer): the first part takes the
        // whole story; spaces that held a continued part become free for the layout run.
        const cont = obj(c['continuation']);
        delete content['continuation'];
        const isContPart = Boolean(cont['fromBlockId']);
        const style = this.hindiStyle(obj(b.style), typo);
        let articleId: string | null = null;
        const key = `b:${b.id}`;
        if (isContPart || this.inContinuedGroup(b, p.blocks)) {
          // Free space: text, story and photo removed (the layout run continues stories into it).
          delete content['text'];
          delete content['paragraphs'];
          blocks.push({ id: idMap.get(b.id)!, src: b, content, style, articleId: null, mediaId: b.type === 'IMAGE' ? null : b.mediaId });
          continue;
        }
        const h = b.articleId ? hiOf.get(b.articleId) : undefined;
        if (h) {
          articleId = h.id;
          content['articleVersion'] = h.version;
          if (b.type === 'HEADLINE') content['text'] = h.headline;
          else if (b.type === 'SUBHEADLINE') content['text'] = h.subheadline ?? h.summary ?? null;
          else if (b.type === 'KICKER' && !props['text']) content['text'] = h.category.translations.find((t) => t.language === 'hi')?.name ?? c['text'] ?? null;
          else if (b.type === 'BYLINE') content['text'] = h.reporter ? (h.reporter.displayNameHi ?? h.reporter.displayNameEn) : null;
          else if (b.type === 'CAPTION') content['text'] = [h.featuredCaption, h.featuredCredit ? `(${h.featuredCredit})` : null].filter(Boolean).join(' ') || null;
          else if (b.type === 'TEXT_FLOW' && Array.isArray(c['paragraphs']) && (c['paragraphs'] as unknown[]).length) content['paragraphs'] = bodyToParagraphs(h.body);
          else if (typeof c['text'] === 'string') ask(`${key}:text`, c['text'] as string);
        } else if (b.type === 'KICKER' && b.articleId && !props['text'] && hiSection.get(b.articleId)) {
          // The section's own Hindi name (e.g. National → राष्ट्रीय), not a machine translation.
          content['text'] = hiSection.get(b.articleId);
        } else {
          if (typeof c['text'] === 'string') ask(`${key}:text`, c['text'] as string);
          if (Array.isArray(c['paragraphs'])) {
            const ps = (c['paragraphs'] as { kind?: string; text?: string }[]).map((x) => ({ kind: (x.kind ?? 'p') as Para['kind'], text: x.text ?? '' }));
            ps.forEach((x, i) => isStrip(x.text) && askStrip(`${key}:sp${i}`, x.text));
            ask(`${key}:paras`, ps.map((x) => (isStrip(x.text) ? { ...x, text: '' } : x)));
          }
        }
        if (typeof props['text'] === 'string') ask(`${key}:ptext`, props['text'] as string);
        // Box titles written in the design (e.g. the index box's “INSIDE”).
        if (typeof props['title'] === 'string') ask(`${key}:ptitle`, props['title'] as string);
        blocks.push({ id: idMap.get(b.id)!, src: b, content, style, articleId, mediaId: b.mediaId });
      }
      plan.push({ page: p, hiPageTemplateId: hiPage?.id ?? null, blocks });
    }

    let translated: TFields = {};
    if (Object.keys(fields).length) {
      const [sl, tl] = [await languageDef(this.prisma as never, 'en'), await languageDef(this.prisma as never, 'hi')];
      if (!sl || !tl) throw new Error('English or Hindi is not set up in Translation settings.');
      translated = (await translateFields(await engineConfig(this.prisma as never, 'INDICTRANS2'), fields, sl, tl, [])).fields;
    }
    const joined = (key: string) => {
      const parts = strips.get(key);
      return parts ? parts.map((x) => (typeof x === 'string' ? x : String(translated[x.key] ?? fields[x.key] ?? ''))).map((x) => x.trim()).join(' | ') : null;
    };
    for (const [key] of strips) if (!key.includes(':sp')) translated[key] = joined(key)!;
    for (const pg of plan)
      for (const b of pg.blocks) {
        const key = `b:${b.src.id}`;
        if (typeof translated[`${key}:text`] === 'string') b.content['text'] = translated[`${key}:text`];
        if (Array.isArray(translated[`${key}:paras`])) b.content['paragraphs'] = (translated[`${key}:paras`] as Para[]).map((x, i) => ({ kind: x.kind, text: joined(`${key}:sp${i}`) ?? x.text ?? '' }));
        else if (Array.isArray(b.content['paragraphs']) && [...strips.keys()].some((k) => k.startsWith(`${key}:sp`)))
          b.content['paragraphs'] = (b.content['paragraphs'] as { kind?: string; text?: string }[]).map((x, i) => ({ kind: x.kind ?? 'p', text: joined(`${key}:sp${i}`) ?? x.text ?? '' }));
        if (typeof translated[`${key}:ptext`] === 'string') b.content['props'] = { ...obj(b.content['props']), text: translated[`${key}:ptext`] };
        if (typeof translated[`${key}:ptitle`] === 'string') b.content['props'] = { ...obj(b.content['props']), title: translated[`${key}:ptitle`] };
      }

    const title = en.title ? ((await this.translateOne(en.title)) ?? en.title) : null;
    const hi = await this.prisma.$transaction(
      async (tx) => {
        const n = await tx.newspaper.create({
          data: {
            publicationId: pub.id,
            editionId: edition.id,
            language: 'hi',
            frequency: pub.frequency,
            issueDate: en.issueDate,
            periodEnd: en.periodEnd,
            issueNumber,
            volumeNumber: en.volumeNumber,
            title,
            isSpecialEdition: en.isSpecialEdition,
            pageCount: en.pageCount,
            templateVersionId: issueTv?.id ?? null,
            createdById: actor.id,
            autoSourceId: en.id,
            autoState: 'BUILDING',
            autoNote: 'Copying the pages into Hindi…',
          },
        });
        for (const pg of plan) {
          const p = pg.page;
          const page = await tx.newspaperPage.create({
            data: { newspaperId: n.id, pageNumber: p.pageNumber, role: p.role, language: null, pageTemplateId: pg.hiPageTemplateId, widthMm: p.widthMm, heightMm: p.heightMm, bleedMm: p.bleedMm, grid: p.grid as Prisma.InputJsonValue, background: p.background, label: p.label, autoLayout: true },
          });
          await tx.pageBlock.createMany({
            data: pg.blocks.map((b) => ({ id: b.id, pageId: page.id, type: b.src.type, name: b.src.name, xMm: b.src.xMm, yMm: b.src.yMm, widthMm: b.src.widthMm, heightMm: b.src.heightMm, rotationDeg: b.src.rotationDeg, zIndex: b.src.zIndex, isLocked: b.src.isLocked, isHidden: b.src.isHidden, isProtected: b.src.isProtected, protectedReason: b.src.protectedReason, style: b.style as Prisma.InputJsonValue, content: b.content as Prisma.InputJsonValue, articleId: b.articleId, mediaId: b.mediaId })),
          });
          for (const b of pg.blocks) if (b.src.nextBlockId && idMap.has(b.src.nextBlockId)) await tx.pageBlock.update({ where: { id: b.id }, data: { nextBlockId: idMap.get(b.src.nextBlockId)! } });
          const placed = pg.blocks.filter((b) => b.articleId);
          if (placed.length) await tx.articlePlacement.createMany({ data: placed.map((b) => ({ newspaperId: n.id, articleId: b.articleId!, pageBlockId: b.id, continuationOrder: 0, placedById: actor.id })) });
        }
        return n;
      },
      { timeout: 60_000 },
    );
    await this.audit.log({ action: 'issue.create', actorId: actor.id, entityType: 'Newspaper', entityId: hi.id, metadata: { automaticHindiOf: en.id, issueNumber, stories: hiOf.size } });
    return hi.id;
  }

  /** A block in a story space whose text frame holds a continued part (its headline repeat etc.). */
  private inContinuedGroup(b: { content: unknown }, all: { content: unknown }[]) {
    const g = obj(obj(b.content)['slot'])['group'];
    if (typeof g !== 'string') return false;
    return all.some((o) => obj(obj(o.content)['slot'])['group'] === g && Boolean(obj(obj(o.content)['continuation'])['fromBlockId']));
  }

  /** The Hindi design's style of the same name; otherwise the same style set in a Devanagari face. */
  private hindiStyle(style: Json, typo: Record<string, Json>): Json {
    const key = typeof style['key'] === 'string' ? (style['key'] as string) : null;
    if (key && typo[key]) return { ...style, text: typo[key] };
    const t = obj(style['text']);
    if (!t['fontFamily']) return style;
    const size = Number(t['fontSizePt'] ?? 9);
    return { ...style, text: { ...t, fontFamily: DEVANAGARI[String(t['fontFamily'])] ?? 'Noto Serif Devanagari', transform: 'none', trackingEm: 0, leadingPt: Math.max(Number(t['leadingPt'] ?? size * 1.2), size * 1.35) } };
  }

  private async translateOne(text: string): Promise<string | null> {
    const [sl, tl] = [await languageDef(this.prisma as never, 'en'), await languageDef(this.prisma as never, 'hi')];
    if (!sl || !tl) return null;
    const r = await translateFields(await engineConfig(this.prisma as never, 'INDICTRANS2'), { t: text }, sl, tl, []);
    return typeof r.fields['t'] === 'string' ? (r.fields['t'] as string) : null;
  }

  // ── 2. Fit the pages in the server's own browser ──
  private async layout(hiId: string, actor: AuthenticatedUser): Promise<LayoutReport> {
    const token = signLayoutToken(this.env.FIELD_ENCRYPTION_KEY, hiId, actor.id);
    const url = `${this.env.ADMIN_INTERNAL_URL.replace(/\/$/, '')}/print/${hiId}/layout?token=${encodeURIComponent(token)}`;
    return runBrowserTask<LayoutReport>({ url, timeoutMs: 15 * 60_000 });
  }
}
