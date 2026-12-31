/**
 * Website translation jobs (shared by the API and the media worker).
 *  · translationSource(): the text of an item to translate, and a fingerprint of it.
 *  · processTranslation(): runs one queued translation through the pair's engine, checks it
 *    (numbers, quotations, glossary), stores a new version as NEEDS_REVIEW. The published
 *    version is never touched; a human approves and publishes.
 * Engines are servers the publisher runs (IndicTrans2 / Ollama / LibreTranslate) — no paid APIs.
 */
import { createHash } from 'node:crypto';
import { articleBodySchema, bodyToPlainText, countWords, sanitizeArticleBody, slugify } from '@trieagle/validation';
import type { PrismaClient } from '@prisma/client';
import { UI_STRINGS_EN, applyGlossaryFixes, checkTranslation, splitSentences, unshout, translateSentences, type Cue, type EngineConfig, type GlossaryEntry, type SiteLanguageDef, type TranslationEngine } from '@trieagle/shared';

export type SubjectType = 'ARTICLE' | 'VIDEO' | 'GALLERY' | 'PAGE' | 'CATEGORY' | 'UI';
export const SUBJECT_TYPES: readonly SubjectType[] = ['ARTICLE', 'VIDEO', 'GALLERY', 'PAGE', 'CATEGORY', 'UI'];
export interface Para {
  kind: 'p' | 'h' | 'quote' | 'li' | 'embed';
  text?: string;
  /** Embedded video/photo/gallery reference, kept as is (never translated). */
  node?: unknown;
}
export type TFields = Record<string, string | string[] | Para[]>;
export interface SourceDoc {
  sourceLang: string;
  title: string;
  fields: TFields;
  hash: string;
  slug: string | null;
  sectionSlug: string | null;
  /** Legal, political, investigative or breaking content: a second person must approve. */
  sensitive: boolean;
  /** Whether readers can see the original (only then is a translation shown on the website). */
  live: boolean;
}

const SENSITIVE_SECTIONS = ['legal', 'politics', 'investigation'];

/** Story body (rich text) → paragraphs; embeds are kept untouched. Inline formatting is not carried over. */
export function bodyParas(body: unknown): Para[] {
  const out: Para[] = [];
  const text = (n: unknown): string => {
    if (!n || typeof n !== 'object') return '';
    const o = n as { text?: string; content?: unknown[]; type?: string };
    if (o.type === 'hardBreak') return ' ';
    return typeof o.text === 'string' ? o.text : (o.content ?? []).map(text).join('');
  };
  for (const n of ((body as { content?: unknown[] } | null)?.content ?? []) as { type?: string; content?: unknown[] }[]) {
    if (n.type === 'paragraph') {
      const t = text(n).trim();
      if (t) out.push({ kind: 'p', text: t });
    } else if (n.type === 'heading') out.push({ kind: 'h', text: text(n).trim() });
    else if (n.type === 'blockquote') out.push({ kind: 'quote', text: text(n).trim() });
    else if (n.type === 'bulletList' || n.type === 'orderedList') for (const li of n.content ?? []) out.push({ kind: 'li', text: text(li).trim() });
    else out.push({ kind: 'embed', node: n });
  }
  return out.filter((p) => p.kind === 'embed' || p.text);
}

const clean = (o: Record<string, unknown>): TFields => Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length : typeof v === 'string' && v.trim()))) as TFields;
const fingerprint = (f: TFields) => createHash('sha1').update(JSON.stringify(f)).digest('hex');

export async function translationSource(prisma: PrismaClient, type: SubjectType, id: string): Promise<SourceDoc | null> {
  const doc = (d: Omit<SourceDoc, 'hash'>): SourceDoc => ({ ...d, hash: fingerprint(d.fields) });
  if (type === 'ARTICLE') {
    const a = await prisma.article.findUnique({ where: { id }, include: { category: true } });
    if (!a) return null;
    return doc({ sourceLang: a.language, title: a.headline, fields: clean({ headline: a.headline, subheadline: a.subheadline, summary: a.summary, seoTitle: a.seoTitle, seoDescription: a.seoDescription, caption: a.featuredCaption, body: bodyParas(a.body) }), slug: a.slug, sectionSlug: a.category.slug, sensitive: SENSITIVE_SECTIONS.includes(a.category.slug) || a.isBreaking, live: a.status === 'PUBLISHED' });
  }
  if (type === 'VIDEO') {
    const v = await prisma.video.findUnique({ where: { id }, include: { category: true } });
    if (!v) return null;
    return doc({ sourceLang: v.language, title: v.title, fields: clean({ title: v.title, description: v.description, seoTitle: v.seoTitle, seoDescription: v.seoDescription }), slug: v.slug, sectionSlug: v.category?.slug ?? null, sensitive: false, live: v.status === 'PUBLISHED' });
  }
  if (type === 'GALLERY') {
    const g = await prisma.photoGallery.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
    if (!g) return null;
    return doc({ sourceLang: g.language, title: g.title, fields: clean({ title: g.title, summary: g.summary, captions: g.items.map((i) => i.caption ?? '') }), slug: g.slug, sectionSlug: null, sensitive: false, live: g.status === 'PUBLISHED' });
  }
  if (type === 'PAGE') {
    const p = await prisma.staticPage.findUnique({ where: { id } });
    if (!p) return null;
    return doc({ sourceLang: p.language, title: p.title, fields: clean({ title: p.title, body: bodyParas(p.body) }), slug: p.key, sectionSlug: null, sensitive: p.key !== 'about', live: p.status === 'PUBLISHED' });
  }
  if (type === 'CATEGORY') {
    const c = await prisma.category.findUnique({ where: { id }, include: { translations: true } });
    const en = c?.translations.find((t) => t.language === 'en') ?? c?.translations[0];
    if (!c || !en) return null;
    return doc({ sourceLang: en.language, title: en.name, fields: clean({ name: en.name, description: en.description }), slug: c.slug, sectionSlug: c.slug, sensitive: false, live: c.isActive });
  }
  return doc({ sourceLang: 'en', title: 'Website interface', fields: { ...UI_STRINGS_EN }, slug: 'ui', sectionSlug: null, sensitive: false, live: true });
}

export interface TranslationSettings {
  engines: {
    INDICTRANS2: { enabled: boolean; endpoint: string };
    LIBRETRANSLATE: { enabled: boolean; endpoint: string; licence: { name: string; note: string; recordedBy: string; recordedAt: string } | null };
    OLLAMA: { enabled: boolean; model: string };
  };
  review: { secondPersonForSensitive: boolean };
  /**
   * Automatic mode (publisher's choice, 2026-12-05): every switched-on language is kept translated
   * (interface, section names, stories, videos) and machine translations go live at once, labelled
   * on the website as not reviewed. Off = the review-first workflow (draft → review → approve → publish).
   * Legal pages are never machine-published.
   */
  auto: { enabled: boolean };
  /** Every published English story gets an automatic Hindi version on the Hindi site (publisher's choice). */
  autoHindi: { enabled: boolean };
}
export const DEFAULT_TRANSLATION_SETTINGS: TranslationSettings = {
  engines: {
    INDICTRANS2: { enabled: false, endpoint: 'http://127.0.0.1:7860' },
    LIBRETRANSLATE: { enabled: false, endpoint: 'http://127.0.0.1:5000', licence: null },
    OLLAMA: { enabled: false, model: 'qwen2.5:7b' },
  },
  review: { secondPersonForSensitive: true },
  auto: { enabled: true },
  autoHindi: { enabled: true },
};
export async function translationSettings(prisma: PrismaClient): Promise<TranslationSettings> {
  const s = (await prisma.systemSetting.findUnique({ where: { key: 'translation.settings' } }))?.value as Partial<TranslationSettings> | undefined;
  const d = DEFAULT_TRANSLATION_SETTINGS;
  return {
    engines: {
      INDICTRANS2: { ...d.engines.INDICTRANS2, ...(s?.engines?.INDICTRANS2 ?? {}) },
      LIBRETRANSLATE: { ...d.engines.LIBRETRANSLATE, ...(s?.engines?.LIBRETRANSLATE ?? {}) },
      OLLAMA: { ...d.engines.OLLAMA, ...(s?.engines?.OLLAMA ?? {}) },
    },
    review: { ...d.review, ...(s?.review ?? {}) },
    auto: { ...d.auto, ...(s?.auto ?? {}) },
    autoHindi: { ...d.autoHindi, ...(s?.autoHindi ?? {}) },
  };
}

/** The connection for an engine, or a clear reason why it cannot be used. */
export async function engineConfig(prisma: PrismaClient, engine: TranslationEngine): Promise<EngineConfig> {
  const s = await translationSettings(prisma);
  if (engine === 'INDICTRANS2') {
    if (!s.engines.INDICTRANS2.enabled) throw new Error('The IndicTrans2 translation server is switched off (Settings → Languages & translation).');
    return { engine, endpoint: s.engines.INDICTRANS2.endpoint };
  }
  if (engine === 'LIBRETRANSLATE') {
    if (!s.engines.LIBRETRANSLATE.enabled) throw new Error('LibreTranslate is switched off.');
    if (!s.engines.LIBRETRANSLATE.licence) throw new Error('LibreTranslate cannot be used until the licence of its language models has been recorded (Argos models publish no licence in their index).');
    return { engine, endpoint: s.engines.LIBRETRANSLATE.endpoint };
  }
  if (!s.engines.OLLAMA.enabled) throw new Error('Translation with the local Ollama model is switched off.');
  const ai = (await prisma.systemSetting.findUnique({ where: { key: 'ai.policy' } }))?.value as { endpoint?: string } | undefined;
  return { engine, endpoint: ai?.endpoint ?? 'http://127.0.0.1:11434', model: s.engines.OLLAMA.model };
}

export async function languageDef(prisma: PrismaClient, code: string): Promise<SiteLanguageDef | null> {
  const l = await prisma.siteLanguage.findUnique({ where: { code } });
  return l ? { code: l.code, name: l.name, nativeName: l.nativeName, script: l.script, dir: l.direction === 'rtl' ? 'rtl' : 'ltr', indicCode: l.indicCode, group: l.group === 'international' ? 'international' : 'indian' } : null;
}

async function glossary(prisma: PrismaClient): Promise<GlossaryEntry[]> {
  return (await prisma.glossaryTerm.findMany()).map((g) => ({ term: g.term, doNotTranslate: g.doNotTranslate, translations: (g.translations ?? {}) as Record<string, string> }));
}

const LABEL: Record<string, string> = { headline: 'Headline', subheadline: 'Sub-headline', summary: 'Summary', seoTitle: 'Search title', seoDescription: 'Search description', caption: 'Photo caption', body: 'Story', title: 'Title', description: 'Description', name: 'Name', captions: 'Photo captions' };

/** Translates a set of fields (strings, string lists and story paragraphs) sentence by sentence. */
export async function translateFields(cfg: EngineConfig, fields: TFields, src: SiteLanguageDef, tgt: SiteLanguageDef, gl: GlossaryEntry[]): Promise<{ fields: TFields; warnings: string[]; model: string }> {
  // Every text unit → its sentences; translate all sentences in chunks, then put them back.
  type Unit = { key: string; idx: number | null; sentences: string[]; source: string };
  const units: Unit[] = [];
  // The whole text, so a word in a CAPITALS headline can take its spelling from the story.
  const context = Object.values(fields).flatMap((v) => (typeof v === 'string' ? [v] : (v as (string | Para)[]).map((i) => (typeof i === 'string' ? i : i.kind === 'embed' ? '' : (i.text ?? ''))))).join('\n');
  const prep = (t: string) => splitSentences(unshout(t, context));
  for (const [key, v] of Object.entries(fields)) {
    if (typeof v === 'string') units.push({ key, idx: null, sentences: prep(v), source: v });
    else (v as (string | Para)[]).forEach((item, idx) => {
      const t = typeof item === 'string' ? item : item.kind === 'embed' ? '' : (item.text ?? '');
      if (t.trim()) units.push({ key, idx, sentences: prep(t), source: t });
    });
  }
  const all = units.flatMap((u) => u.sentences);
  const out: string[] = [];
  let model: string = cfg.engine;
  for (let i = 0; i < all.length; i += 24) {
    const r = await translateSentences(cfg, all.slice(i, i + 24), src, tgt);
    out.push(...r.out);
    model = r.model;
  }
  const result: TFields = JSON.parse(JSON.stringify(fields));
  const warnings: string[] = [];
  let k = 0;
  // IndicTrans2 sometimes glues quotation marks to the neighbouring words ("ने'दूसरा'फिल्म"):
  // put the spaces back for Indian-script output (English text is left as it is).
  const spaceQuotes = (t: string) =>
    tgt.script === 'Latn' ? t : t.replace(/(\S)(['"‘“])(\S[^'"‘’“”]*?)(['"’”])(?=\S)/gu, (_m, a: string, o: string, mid: string, c: string) => `${a} ${o}${mid}${c} `).replace(/(\S)(['"‘“])(?=\S[^'"‘’“”]*?['"’”])/gu, '$1 $2');
  for (const u of units) {
    const t = applyGlossaryFixes(u.source, spaceQuotes(out.slice(k, k + u.sentences.length).join(' ')), tgt.code, gl);
    k += u.sentences.length;
    if (u.idx === null) result[u.key] = t;
    else {
      const arr = result[u.key] as (string | Para)[];
      arr[u.idx] = typeof arr[u.idx] === 'string' ? t : { ...(arr[u.idx] as Para), text: t };
    }
    for (const w of checkTranslation(u.source, t, tgt.code, gl)) warnings.push(`${LABEL[u.key] ?? u.key}${u.idx !== null ? ` ${u.idx + 1}` : ''}: ${w}`);
  }
  return { fields: result, warnings: [...new Set(warnings)].slice(0, 50), model };
}

/**
 * Version of the automatic-Hindi translator. Stored with each machine copy's source hash; older
 * untouched copies are re-translated in the background (newest first, one at a time).
 * t2 (2026-12-30): CAPITALS headlines put into normal case first; glossary wrong forms fixed.
 * t3 (2026-12-31): units joined to numbers ("98.51-CRORE") also put into normal case.
 */
export const AUTO_HINDI_VERSION = 't3';
const stamped = (hash: string) => `${hash}:${AUTO_HINDI_VERSION}`;

/** Runs one queued translation. Never touches the published version. */
export async function processTranslation(prisma: PrismaClient, id: string): Promise<'done' | 'failed' | 'retry'> {
  const t = await prisma.contentTranslation.findUnique({ where: { id } });
  if (!t) return 'failed';
  const fail = async (message: string, final: boolean) => {
    await prisma.contentTranslation.update({ where: { id }, data: { status: final ? 'FAILED' : 'QUEUED', error: message.slice(0, 500) } });
    return final ? ('failed' as const) : ('retry' as const);
  };
  try {
    const src = await translationSource(prisma, t.subjectType as SubjectType, t.subjectId);
    if (!src) return await fail('The original no longer exists.', true);
    const pair = await prisma.translationPair.findUnique({ where: { source_target: { source: src.sourceLang, target: t.targetLang } } });
    if (!pair || !pair.enabled || !pair.verified) return await fail(`The pair ${src.sourceLang} → ${t.targetLang} is not enabled (test and verify it under Languages & translation).`, true);
    const [sl, tl] = [await languageDef(prisma, src.sourceLang), await languageDef(prisma, t.targetLang)];
    if (!sl || !tl) return await fail('Unknown language.', true);
    const cfg = await engineConfig(prisma, pair.engine as TranslationEngine);
    const r = await translateFields(cfg, src.fields, sl, tl, await glossary(prisma));
    const version = t.version + 1;
    // Automatic mode: publish straight away (shown as "machine-translated, not reviewed") unless the
    // language is switched off, the original is not live, or it is a legal page.
    const target = await prisma.siteLanguage.findUnique({ where: { code: t.targetLang }, select: { websiteEnabled: true } });
    const autoPublish = (await translationSettings(prisma)).auto.enabled && Boolean(target?.websiteEnabled) && src.live && t.subjectType !== 'PAGE';
    const now = new Date();
    await prisma.$transaction([
      prisma.translationVersion.create({ data: { translationId: id, version, fields: r.fields as object, origin: 'MACHINE', engine: pair.engine, model: r.model, sourceHash: src.hash } }),
      prisma.contentTranslation.update({
        where: { id },
        data: {
          status: autoPublish ? 'PUBLISHED' : 'NEEDS_REVIEW', version, fields: r.fields as object, warnings: r.warnings, sourceHash: src.hash, sourceLang: src.sourceLang, engine: pair.engine, model: r.model, error: null, slug: src.slug, sectionSlug: src.sectionSlug,
          ...(autoPublish ? { publishedFields: r.fields as object, publishedVersion: version, publishedSourceHash: src.hash, publishedAt: now, publishedById: null, approvedById: null, approvedAt: null } : {}),
        },
      }),
    ]);
    return 'done';
  } catch (e) {
    return fail((e as Error).message, t.attempts >= 3);
  }
}

/** Translates the cues of a subtitle track queued as TRANSLATING (one cue = one sentence unit). */
export async function processSubtitleTrack(prisma: PrismaClient, trackId: string): Promise<'done' | 'failed'> {
  const tr = await prisma.subtitleTrack.findUnique({ where: { id: trackId } });
  if (!tr?.translatedFromId) return 'failed';
  try {
    const from = await prisma.subtitleTrack.findUnique({ where: { id: tr.translatedFromId } });
    if (!from) throw new Error('The source track no longer exists.');
    const pair = await prisma.translationPair.findUnique({ where: { source_target: { source: from.language, target: tr.language } } });
    if (!pair?.enabled || !pair.verified) throw new Error(`The pair ${from.language} → ${tr.language} is not enabled.`);
    const [sl, tl] = [await languageDef(prisma, from.language), await languageDef(prisma, tr.language)];
    if (!sl || !tl) throw new Error('Unknown language.');
    const cues = from.cues as unknown as Cue[];
    const r = await translateFields(await engineConfig(prisma, pair.engine as TranslationEngine), { cues: cues.map((c) => c.text) }, sl, tl, await glossary(prisma));
    const texts = r.fields['cues'] as string[];
    await prisma.subtitleTrack.update({ where: { id: trackId }, data: { cues: cues.map((c, i) => ({ start: c.start, end: c.end, text: texts[i] ?? '' })) as object, status: 'NEEDS_REVIEW' } });
    return 'done';
  } catch (e) {
    await prisma.subtitleTrack.update({ where: { id: trackId }, data: { status: 'FAILED', label: `${tr.label.replace(/ — failed:.*$/, '')} — failed: ${(e as Error).message}`.slice(0, 300) } });
    return 'failed';
  }
}

let lastSweep = 0;
/**
 * Automatic mode: queues what is missing or out of date for every switched-on language that has a
 * working pair from the original's language (interface, section names, recent stories and videos,
 * newest first). Runs when the queue is empty, at most once a minute; at most 30 items per pass.
 */
export async function autoTranslateSweep(prisma: PrismaClient, opts: { force?: boolean } = {}): Promise<number> {
  if (!opts.force && Date.now() - lastSweep < 60_000) return 0;
  lastSweep = Date.now();
  const s = await translationSettings(prisma);
  if (!s.auto.enabled) return 0;
  const langs = await prisma.siteLanguage.findMany({ where: { websiteEnabled: true, code: { notIn: ['en', 'hi'] } }, select: { code: true } });
  if (!langs.length) return 0;
  const pairs = await prisma.translationPair.findMany({ where: { enabled: true, verified: true, target: { in: langs.map((l) => l.code) } } });
  const has = (src: string, tgt: string) => pairs.some((p) => p.source === src && p.target === tgt);
  const since = new Date(Date.now() - 90 * 86_400_000);
  const [cats, arts, vids] = await Promise.all([
    prisma.category.findMany({ where: { isActive: true }, select: { id: true, updatedAt: true } }),
    prisma.article.findMany({ where: { status: 'PUBLISHED', publishedAt: { gte: since } }, select: { id: true, language: true, updatedAt: true }, orderBy: { publishedAt: 'desc' }, take: 300 }),
    prisma.video.findMany({ where: { status: 'PUBLISHED' }, select: { id: true, language: true, updatedAt: true }, orderBy: { publishedAt: 'desc' }, take: 100 }),
  ]);
  type Want = { type: SubjectType; id: string; src: string; updatedAt: Date | null };
  const wants: Want[] = [
    { type: 'UI' as SubjectType, id: 'ui', src: 'en', updatedAt: null },
    ...cats.map((c) => ({ type: 'CATEGORY' as SubjectType, id: c.id, src: 'en', updatedAt: c.updatedAt })),
    ...arts.map((a) => ({ type: 'ARTICLE' as SubjectType, id: a.id, src: a.language as string, updatedAt: a.updatedAt })),
    ...vids.map((v) => ({ type: 'VIDEO' as SubjectType, id: v.id, src: v.language as string, updatedAt: v.updatedAt })),
  ];
  const existing = await prisma.contentTranslation.findMany({ where: { targetLang: { in: langs.map((l) => l.code) }, subjectId: { in: wants.map((w) => w.id) } }, select: { id: true, subjectType: true, subjectId: true, targetLang: true, status: true, updatedAt: true, sourceHash: true } });
  const key = (t: string, id: string, l: string) => `${t}|${id}|${l}`;
  const byKey = new Map(existing.map((e) => [key(e.subjectType, e.subjectId, e.targetLang), e]));
  let queued = 0;
  for (const w of wants) {
    for (const l of langs) {
      if (queued >= 30) return queued;
      if (!has(w.src, l.code)) continue;
      const cur = byKey.get(key(w.type, w.id, l.code));
      if (cur && ['QUEUED', 'TRANSLATING', 'FAILED'].includes(cur.status)) continue;
      if (cur && w.type !== 'UI' && !(w.updatedAt && w.updatedAt > cur.updatedAt)) continue; // up to date (UI: compared by content below)
      if (cur) {
        const doc = await translationSource(prisma, w.type, w.id);
        if (!doc || doc.hash === cur.sourceHash) continue;
        await prisma.contentTranslation.update({ where: { id: cur.id }, data: { status: 'QUEUED', attempts: 0, error: null } });
      } else {
        const doc = await translationSource(prisma, w.type, w.id);
        if (!doc) continue;
        await prisma.contentTranslation.create({ data: { subjectType: w.type, subjectId: w.id, sourceLang: doc.sourceLang, targetLang: l.code, status: 'QUEUED', slug: doc.slug, sectionSlug: doc.sectionSlug } });
      }
      queued++;
    }
  }
  return queued;
}

/**
 * Whole-page website translation: translates up to 40 queued texts of one language in one engine
 * call (English → that language; texts are short, so batching keeps the single CPU core efficient).
 */
export async function stringTranslationTick(prisma: PrismaClient): Promise<boolean> {
  const first = await prisma.stringTranslation.findFirst({ where: { status: 'QUEUED' }, orderBy: { createdAt: 'asc' }, select: { lang: true } });
  if (!first) return false;
  const rows = await prisma.stringTranslation.findMany({ where: { status: 'QUEUED', lang: first.lang }, orderBy: { createdAt: 'asc' }, take: 40 });
  const pair = await prisma.translationPair.findUnique({ where: { source_target: { source: 'en', target: first.lang } } });
  const fail = (msg: string) => prisma.stringTranslation.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { status: 'FAILED', error: msg.slice(0, 300) } });
  if (!pair?.enabled || !pair.verified) {
    await fail(`English → ${first.lang} is not switched on`);
    return true;
  }
  try {
    const [sl, tl] = [await languageDef(prisma, 'en'), await languageDef(prisma, first.lang)];
    if (!sl || !tl) throw new Error('Unknown language');
    const r = await translateFields(await engineConfig(prisma, pair.engine as TranslationEngine), { items: rows.map((x) => x.source) }, sl, tl, await glossary(prisma));
    const out = (r.fields['items'] as string[]) ?? [];
    await prisma.$transaction(rows.map((row, i) => prisma.stringTranslation.update({ where: { id: row.id }, data: out[i]?.trim() ? { status: 'DONE', text: out[i], error: null } : { status: 'FAILED', error: 'empty output', attempts: { increment: 1 } } })));
  } catch (e) {
    const msg = (e as Error).message;
    // Engine briefly unavailable: try again later (up to 3 times), then give up on these texts.
    await prisma.stringTranslation.updateMany({ where: { id: { in: rows.map((r) => r.id) }, attempts: { lt: 3 } }, data: { attempts: { increment: 1 }, error: msg.slice(0, 300), updatedAt: new Date() } });
    await prisma.stringTranslation.updateMany({ where: { id: { in: rows.map((r) => r.id) }, attempts: { gte: 3 } }, data: { status: 'FAILED' } });
  }
  return true;
}

// ── Automatic Hindi versions of English stories ──────────────────────────────────────────
/** Builds a story body from translated paragraphs (lists regrouped; embeds kept as they were). */
function parasToDoc(paras: Para[]) {
  const content: unknown[] = [];
  let list: unknown[] | null = null;
  const text = (t: string) => (t ? [{ type: 'text', text: t }] : []);
  for (const p of paras) {
    if (p.kind === 'li') {
      if (!list) content.push({ type: 'bulletList', content: (list = []) });
      list.push({ type: 'listItem', content: [{ type: 'paragraph', content: text(p.text ?? '') }] });
      continue;
    }
    list = null;
    if (p.kind === 'embed') content.push(p.node);
    else if (p.kind === 'h') content.push({ type: 'heading', attrs: { level: 2 }, content: text(p.text ?? '') });
    else if (p.kind === 'quote') content.push({ type: 'blockquote', content: [{ type: 'paragraph', content: text(p.text ?? '') }] });
    else content.push({ type: 'paragraph', content: text(p.text ?? '') });
  }
  return { type: 'doc', content };
}
async function uniqueHindiSlug(prisma: PrismaClient, base: string) {
  const root = slugify(base) || 'story';
  for (let i = 1; i < 500; i++) {
    const slug = i === 1 ? root : `${root}-${i}`;
    if (!(await prisma.article.findUnique({ where: { language_slug: { language: 'hi', slug } }, select: { id: true } }))) return slug;
  }
  return `${root}-${Date.now()}`;
}
const autoHindiFailures = new Map<string, number>();
let autoHindiIdleUntil = 0;

/**
 * One unit of automatic-Hindi work:
 *  1. a published English story without a Hindi version gets one (translated, published, linked);
 *  2. an automatic Hindi version whose English story changed is re-translated — unless an editor
 *     has edited the Hindi version since (then it is left alone);
 *  3. when the English story is unpublished or archived, its automatic Hindi version follows.
 * The featured photo's Hindi alt text is filled from the English one when missing.
 */
export async function autoHindiTick(prisma: PrismaClient): Promise<boolean> {
  if (Date.now() < autoHindiIdleUntil) return false;
  const s = await translationSettings(prisma);
  if (!s.autoHindi.enabled || !s.engines.INDICTRANS2.enabled) {
    autoHindiIdleUntil = Date.now() + 30_000;
    return false;
  }
  // 3. Follow the English story's status.
  const stale = await prisma.$queryRaw<{ id: string; status: string; estatus: string }[]>`
    SELECT h.id, h.status::text AS status, e.status::text AS estatus FROM articles h JOIN articles e ON e.id = h.auto_translated_from_id
    WHERE h.auto_written_version = h.version AND h.status = 'PUBLISHED' AND e.status <> 'PUBLISHED' LIMIT 1`;
  if (stale[0]) {
    const to = stale[0].estatus === 'ARCHIVED' ? 'ARCHIVED' : 'APPROVED';
    await prisma.article.update({ where: { id: stale[0].id }, data: { status: to as never, ...(to === 'ARCHIVED' ? { archivedAt: new Date() } : {}), version: { increment: 1 }, autoWrittenVersion: { increment: 1 } } });
    return true;
  }
  const back = await prisma.$queryRaw<{ id: string }[]>`
    SELECT h.id FROM articles h JOIN articles e ON e.id = h.auto_translated_from_id
    WHERE h.auto_written_version = h.version AND h.status <> 'PUBLISHED' AND e.status = 'PUBLISHED' LIMIT 1`;
  if (back[0]) {
    await prisma.article.update({ where: { id: back[0].id }, data: { status: 'PUBLISHED', archivedAt: null, publishedAt: new Date(), version: { increment: 1 }, autoWrittenVersion: { increment: 1 } } });
    return true;
  }
  // 2. Updated English stories (automatic, untouched Hindi versions only).
  const changed = await prisma.$queryRaw<{ id: string; eid: string }[]>`
    SELECT h.id, e.id AS eid FROM articles h JOIN articles e ON e.id = h.auto_translated_from_id
    WHERE h.auto_written_version = h.version AND e.status = 'PUBLISHED' AND e.updated_at > h.updated_at LIMIT 5`;
  let target: { enId: string; hiId: string | null } | null = null;
  for (const c of changed) {
    const src = await translationSource(prisma, 'ARTICLE', c.eid);
    const h = await prisma.article.findUnique({ where: { id: c.id }, select: { autoSourceHash: true } });
    if (src && h && stamped(src.hash) !== h.autoSourceHash && src.hash !== h.autoSourceHash) {
      target = { enId: c.eid, hiId: c.id };
      break;
    }
    // Same content (e.g. only a workflow or date change): follow the English date, mark as seen.
    await prisma.$executeRaw`UPDATE articles h SET updated_at = now(), published_at = e.published_at FROM articles e WHERE h.id = ${c.id}::uuid AND e.id = ${c.eid}::uuid`;
  }
  // 1. English stories without a Hindi version, newest first.
  if (!target) {
    const fresh = await prisma.article.findMany({
      where: { language: 'en', status: 'PUBLISHED', OR: [{ storyGroupId: null }, { storyGroup: { articles: { none: { language: 'hi' } } } }] },
      orderBy: { publishedAt: 'desc' },
      select: { id: true },
      take: 20,
    });
    const next = fresh.find((a) => (autoHindiFailures.get(a.id) ?? 0) < Date.now());
    if (next) target = { enId: next.id, hiId: null };
  }
  // 3. Untouched machine copies made by an older translator version: translate again, newest first.
  if (!target) {
    const old = await prisma.$queryRaw<{ id: string; eid: string }[]>`
      SELECT h.id, e.id AS eid FROM articles h JOIN articles e ON e.id = h.auto_translated_from_id
      WHERE h.auto_written_version = h.version AND h.status = 'PUBLISHED' AND e.status = 'PUBLISHED'
        AND (h.auto_source_hash IS NULL OR h.auto_source_hash NOT LIKE ${'%:' + AUTO_HINDI_VERSION})
      ORDER BY e.published_at DESC NULLS LAST LIMIT 20`;
    const o = old.find((x) => (autoHindiFailures.get(x.eid) ?? 0) < Date.now());
    if (o) target = { enId: o.eid, hiId: o.id };
  }
  if (!target) {
    autoHindiIdleUntil = Date.now() + 15_000;
    return false;
  }
  const en = await prisma.article.findUnique({ where: { id: target.enId }, include: { editions: { include: { edition: true } }, featuredMedia: true } });
  if (!en) return false;
  try {
    const src = await translationSource(prisma, 'ARTICLE', en.id);
    if (!src) return false;
    const [sl, tl] = [await languageDef(prisma, 'en'), await languageDef(prisma, 'hi')];
    if (!sl || !tl) throw new Error('Unknown language');
    const cfg = await engineConfig(prisma, 'INDICTRANS2');
    const r = await translateFields(cfg, src.fields, sl, tl, await glossary(prisma));
    const f = r.fields;
    const str = (k: string) => (typeof f[k] === 'string' && (f[k] as string).trim() ? (f[k] as string) : null);
    const parsed = articleBodySchema.safeParse(parasToDoc((f['body'] as Para[] | undefined) ?? []));
    if (!parsed.success) throw new Error(`Translated body invalid: ${parsed.error.issues[0]?.message}`);
    const body = sanitizeArticleBody(parsed.data);
    const bodyText = bodyToPlainText(body);
    const headline = str('headline') ?? en.headline;
    // Photo: Hindi description from the English one when missing (needed for publication).
    if (en.featuredMedia && !en.featuredMedia.altTextHi && en.featuredMedia.altTextEn) {
      const alt = await translateFields(cfg, { alt: en.featuredMedia.altTextEn }, sl, tl, []);
      const altHi = typeof alt.fields['alt'] === 'string' ? (alt.fields['alt'] as string) : null;
      if (altHi) await prisma.media.update({ where: { id: en.featuredMedia.id }, data: { altTextHi: altHi } });
    }
    const common = {
      headline,
      subheadline: str('subheadline'),
      summary: str('summary'),
      seoTitle: str('seoTitle'),
      seoDescription: str('seoDescription'),
      featuredCaption: str('caption'),
      body: body as object,
      bodyText,
      wordCount: countWords(bodyText),
      categoryId: en.categoryId,
      subcategoryId: en.subcategoryId,
      featuredMediaId: en.featuredMediaId,
      featuredCredit: en.featuredCredit,
      reporterId: en.reporterId,
      isBreaking: en.isBreaking,
      isFeatured: en.isFeatured,
      isSponsored: en.isSponsored,
      sponsorLabel: en.sponsorLabel,
      incidentDate: en.incidentDate,
      autoSourceHash: stamped(src.hash),
    };
    // More photos: the same photos, captions translated.
    const enPhotos = await prisma.articlePhoto.findMany({ where: { articleId: en.id }, orderBy: { sortOrder: 'asc' } });
    const capIn = Object.fromEntries(enPhotos.flatMap((p, i) => (p.caption ? [[`c${i}`, p.caption]] : [])));
    const capOut = Object.keys(capIn).length ? (await translateFields(cfg, capIn, sl, tl, await glossary(prisma))).fields : {};
    const hiPhotos = (articleId: string) => enPhotos.map((p, i) => ({ articleId, mediaId: p.mediaId, sortOrder: i, caption: typeof capOut[`c${i}`] === 'string' ? (capOut[`c${i}`] as string) : p.caption }));
    const now = new Date();
    if (target.hiId) {
      const h = await prisma.article.findUnique({ where: { id: target.hiId }, select: { version: true } });
      await prisma.article.update({ where: { id: target.hiId }, data: { ...common, publishedAt: en.publishedAt ?? now, version: (h?.version ?? 0) + 1, autoWrittenVersion: (h?.version ?? 0) + 1 } });
      await prisma.articlePhoto.deleteMany({ where: { articleId: target.hiId } });
      if (enPhotos.length) await prisma.articlePhoto.createMany({ data: hiPhotos(target.hiId) });
    } else {
      const groupId = en.storyGroupId ?? (await prisma.storyGroup.create({ data: {} })).id;
      if (!en.storyGroupId) await prisma.article.update({ where: { id: en.id }, data: { storyGroupId: groupId, updatedAt: en.updatedAt } });
      // Hindi editions with the same address as the English story's editions.
      const hiEditions = await prisma.edition.findMany({ where: { slug: { in: en.editions.map((x) => x.edition.slug) }, publication: { language: 'hi' } }, select: { id: true } });
      const created = await prisma.article.create({
        data: {
          ...common,
          language: 'hi',
          slug: await uniqueHindiSlug(prisma, headline),
          status: 'PUBLISHED',
          // Same date as the English story (it may be an older story added now).
          publishedAt: en.publishedAt ?? now,
          firstPublishedAt: en.firstPublishedAt ?? en.publishedAt ?? now,
          authorId: en.authorId,
          editorId: en.editorId,
          storyGroupId: groupId,
          editorialNotes: `Automatic Hindi version, machine-translated from the English story (IndicTrans2 · ${r.model}). Editing it here makes it a normal, reviewed article that is no longer updated automatically.`,
          autoTranslatedFromId: en.id,
          autoWrittenVersion: 1,
          version: 1,
          editions: { create: hiEditions.map((e) => ({ editionId: e.id })) },
        },
      });
      if (enPhotos.length) await prisma.articlePhoto.createMany({ data: hiPhotos(created.id) });
    }
    autoHindiFailures.delete(en.id);
  } catch (e) {
    // Engine busy or story not translatable right now: try this story again in 10 minutes.
    autoHindiFailures.set(en.id, Date.now() + 10 * 60_000);
    console.error(JSON.stringify({ svc: 'auto-hindi', article: en.id, error: (e as Error).message }));
  }
  return true;
}

/**
 * Hindi version of an English story that is in a newspaper but has none yet (e.g. a story that is
 * only in print): machine-translated like the automatic Hindi stories, linked the same way, but
 * kept APPROVED (not on the website). If the English story is published later, the automatic-Hindi
 * job publishes this version with it. Returns the existing version when there is one.
 */
export async function hindiVersionFor(prisma: PrismaClient, enId: string): Promise<string | null> {
  const en = await prisma.article.findUnique({ where: { id: enId }, include: { editions: { include: { edition: true } } } });
  if (!en || en.language !== 'en') return null;
  if (en.storyGroupId) {
    const have = await prisma.article.findFirst({ where: { storyGroupId: en.storyGroupId, language: 'hi' }, select: { id: true } });
    if (have) return have.id;
  }
  const src = await translationSource(prisma, 'ARTICLE', en.id);
  const [sl, tl] = [await languageDef(prisma, 'en'), await languageDef(prisma, 'hi')];
  if (!src || !sl || !tl) return null;
  const r = await translateFields(await engineConfig(prisma, 'INDICTRANS2'), src.fields, sl, tl, await glossary(prisma));
  const f = r.fields;
  const str = (k: string) => (typeof f[k] === 'string' && (f[k] as string).trim() ? (f[k] as string) : null);
  const parsed = articleBodySchema.safeParse(parasToDoc((f['body'] as Para[] | undefined) ?? []));
  if (!parsed.success) throw new Error(`Translated body invalid: ${parsed.error.issues[0]?.message}`);
  const body = sanitizeArticleBody(parsed.data);
  const bodyText = bodyToPlainText(body);
  const headline = str('headline') ?? en.headline;
  const groupId = en.storyGroupId ?? (await prisma.storyGroup.create({ data: {} })).id;
  if (!en.storyGroupId) await prisma.article.update({ where: { id: en.id }, data: { storyGroupId: groupId, updatedAt: en.updatedAt } });
  const hiEditions = await prisma.edition.findMany({ where: { slug: { in: en.editions.map((x) => x.edition.slug) }, publication: { language: 'hi' } }, select: { id: true } });
  const created = await prisma.article.create({
    data: {
      headline,
      subheadline: str('subheadline'),
      summary: str('summary'),
      seoTitle: str('seoTitle'),
      seoDescription: str('seoDescription'),
      featuredCaption: str('caption'),
      body: body as object,
      bodyText,
      wordCount: countWords(bodyText),
      categoryId: en.categoryId,
      subcategoryId: en.subcategoryId,
      featuredMediaId: en.featuredMediaId,
      featuredCredit: en.featuredCredit,
      reporterId: en.reporterId,
      isBreaking: en.isBreaking,
      isFeatured: en.isFeatured,
      isSponsored: en.isSponsored,
      sponsorLabel: en.sponsorLabel,
      incidentDate: en.incidentDate,
      autoSourceHash: stamped(src.hash),
      language: 'hi',
      slug: await uniqueHindiSlug(prisma, headline),
      status: 'APPROVED',
      authorId: en.authorId,
      editorId: en.editorId,
      storyGroupId: groupId,
      editorialNotes: `Automatic Hindi version for the newspaper, machine-translated from the English story (IndicTrans2 · ${r.model}). Editing it here makes it a normal, reviewed article that is no longer updated automatically.`,
      autoTranslatedFromId: en.id,
      autoWrittenVersion: 1,
      version: 1,
      editions: { create: hiEditions.map((e) => ({ editionId: e.id })) },
    },
  });
  return created.id;
}

/** One unit of translation work per call (worker loop). Returns true when something was done. */
export async function translationTick(prisma: PrismaClient): Promise<boolean> {
  if (await stringTranslationTick(prisma)) return true; // readers are waiting for these
  if (await autoHindiTick(prisma)) return true;
  await prisma.contentTranslation.updateMany({ where: { status: 'TRANSLATING', startedAt: { lt: new Date(Date.now() - 60 * 60_000) } }, data: { status: 'QUEUED' } });
  // Menus and section names first, then in queue order (the sweep queues the newest stories first,
  // in small batches, so a new story waits at most one batch behind the backlog).
  const next =
    (await prisma.contentTranslation.findFirst({ where: { status: 'QUEUED', subjectType: { in: ['UI', 'CATEGORY'] } }, orderBy: { createdAt: 'asc' }, select: { id: true } })) ??
    (await prisma.contentTranslation.findFirst({ where: { status: 'QUEUED' }, orderBy: { updatedAt: 'asc' }, select: { id: true } }));
  if (next) {
    const claimed = await prisma.contentTranslation.updateMany({ where: { id: next.id, status: 'QUEUED' }, data: { status: 'TRANSLATING', startedAt: new Date(), attempts: { increment: 1 } } });
    if (claimed.count === 1) await processTranslation(prisma, next.id);
    return true;
  }
  const sub = await prisma.subtitleTrack.findFirst({ where: { status: 'TRANSLATING' }, orderBy: { updatedAt: 'asc' }, select: { id: true } });
  if (sub) {
    await processSubtitleTrack(prisma, sub.id);
    return true;
  }
  return false; // whole-page translation (stringTranslationTick) replaced the story-by-story sweep
}
