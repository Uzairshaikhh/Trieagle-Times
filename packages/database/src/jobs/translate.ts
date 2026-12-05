/**
 * Website translation jobs (shared by the API and the media worker).
 *  · translationSource(): the text of an item to translate, and a fingerprint of it.
 *  · processTranslation(): runs one queued translation through the pair's engine, checks it
 *    (numbers, quotations, glossary), stores a new version as NEEDS_REVIEW. The published
 *    version is never touched; a human approves and publishes.
 * Engines are servers the publisher runs (IndicTrans2 / Ollama / LibreTranslate) — no paid APIs.
 */
import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { UI_STRINGS_EN, checkTranslation, splitSentences, translateSentences, type Cue, type EngineConfig, type GlossaryEntry, type SiteLanguageDef, type TranslationEngine } from '@trieagle/shared';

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
}
export const DEFAULT_TRANSLATION_SETTINGS: TranslationSettings = {
  engines: {
    INDICTRANS2: { enabled: false, endpoint: 'http://127.0.0.1:7860' },
    LIBRETRANSLATE: { enabled: false, endpoint: 'http://127.0.0.1:5000', licence: null },
    OLLAMA: { enabled: false, model: 'qwen2.5:7b' },
  },
  review: { secondPersonForSensitive: true },
  auto: { enabled: true },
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
  for (const [key, v] of Object.entries(fields)) {
    if (typeof v === 'string') units.push({ key, idx: null, sentences: splitSentences(v), source: v });
    else (v as (string | Para)[]).forEach((item, idx) => {
      const t = typeof item === 'string' ? item : item.kind === 'embed' ? '' : (item.text ?? '');
      if (t.trim()) units.push({ key, idx, sentences: splitSentences(t), source: t });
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
  for (const u of units) {
    const t = out.slice(k, k + u.sentences.length).join(' ');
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

/** One unit of translation work per call (worker loop). Returns true when something was done. */
export async function translationTick(prisma: PrismaClient): Promise<boolean> {
  if (await stringTranslationTick(prisma)) return true; // readers are waiting for these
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
