/**
 * Website translation (publisher's rule: free, self-hosted, commercially permitted models only).
 * The E-NEWSPAPER stays English/Hindi only (see EPAPER_LANGUAGES); these languages are for the
 * digital platform. Nothing here calls a paid API: every engine is a server the publisher runs.
 *
 * Engines and verified model licences (checked 2026-12-04 on the official pages):
 *  · INDICTRANS2 — AI4Bharat IndicTrans2 checkpoints (en-indic, indic-en, indic-indic): MIT.
 *    English ↔ 22 scheduled Indian languages and Indian ↔ Indian. Helper IndicTransToolkit: MIT.
 *  · OLLAMA — a local LLM; only models whose licence permits commercial use, e.g.
 *    qwen2.5:7b (Apache-2.0). NOT qwen2.5:3b (qwen-research licence).
 *  · LIBRETRANSLATE — code AGPL-3.0; its Argos model packages publish NO licence in their index,
 *    so a pair using it can only be enabled after the publisher records the model's licence.
 */

export type TranslationEngine = 'INDICTRANS2' | 'LIBRETRANSLATE' | 'OLLAMA';

export interface SiteLanguageDef {
  code: string;
  name: string;
  nativeName: string;
  script: string;
  dir: 'ltr' | 'rtl';
  /** FLORES-200 code used by IndicTrans2; null if IndicTrans2 does not support the language. */
  indicCode: string | null;
  group: 'indian' | 'international';
}

/** Initial catalogue. All are OFF for the website until a pair is tested and verified. */
export const SITE_LANGUAGE_CATALOGUE: readonly SiteLanguageDef[] = [
  { code: 'en', name: 'English', nativeName: 'English', script: 'Latn', dir: 'ltr', indicCode: 'eng_Latn', group: 'indian' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', script: 'Deva', dir: 'ltr', indicCode: 'hin_Deva', group: 'indian' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', script: 'Deva', dir: 'ltr', indicCode: 'mar_Deva', group: 'indian' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', script: 'Gujr', dir: 'ltr', indicCode: 'guj_Gujr', group: 'indian' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', script: 'Arab', dir: 'rtl', indicCode: 'urd_Arab', group: 'indian' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', script: 'Beng', dir: 'ltr', indicCode: 'ben_Beng', group: 'indian' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', script: 'Taml', dir: 'ltr', indicCode: 'tam_Taml', group: 'indian' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', script: 'Telu', dir: 'ltr', indicCode: 'tel_Telu', group: 'indian' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', script: 'Knda', dir: 'ltr', indicCode: 'kan_Knda', group: 'indian' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', script: 'Mlym', dir: 'ltr', indicCode: 'mal_Mlym', group: 'indian' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', script: 'Guru', dir: 'ltr', indicCode: 'pan_Guru', group: 'indian' },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ', script: 'Orya', dir: 'ltr', indicCode: 'ory_Orya', group: 'indian' },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া', script: 'Beng', dir: 'ltr', indicCode: 'asm_Beng', group: 'indian' },
  { code: 'sa', name: 'Sanskrit', nativeName: 'संस्कृतम्', script: 'Deva', dir: 'ltr', indicCode: 'san_Deva', group: 'indian' },
  { code: 'ks', name: 'Kashmiri', nativeName: 'کٲشُر', script: 'Arab', dir: 'rtl', indicCode: 'kas_Arab', group: 'indian' },
  { code: 'ne', name: 'Nepali', nativeName: 'नेपाली', script: 'Deva', dir: 'ltr', indicCode: 'npi_Deva', group: 'indian' },
  { code: 'kok', name: 'Konkani', nativeName: 'कोंकणी', script: 'Deva', dir: 'ltr', indicCode: 'gom_Deva', group: 'indian' },
  { code: 'sd', name: 'Sindhi', nativeName: 'سنڌي', script: 'Arab', dir: 'rtl', indicCode: 'snd_Arab', group: 'indian' },
  { code: 'mni', name: 'Manipuri', nativeName: 'ꯃꯤꯇꯩꯂꯣꯟ', script: 'Mtei', dir: 'ltr', indicCode: 'mni_Mtei', group: 'indian' },
  { code: 'brx', name: 'Bodo', nativeName: 'बड़ो', script: 'Deva', dir: 'ltr', indicCode: 'brx_Deva', group: 'indian' },
  { code: 'doi', name: 'Dogri', nativeName: 'डोगरी', script: 'Deva', dir: 'ltr', indicCode: 'doi_Deva', group: 'indian' },
  { code: 'mai', name: 'Maithili', nativeName: 'मैथिली', script: 'Deva', dir: 'ltr', indicCode: 'mai_Deva', group: 'indian' },
  { code: 'sat', name: 'Santali', nativeName: 'ᱥᱟᱱᱛᱟᱲᱤ', script: 'Olck', dir: 'ltr', indicCode: 'sat_Olck', group: 'indian' },
  { code: 'fr', name: 'French', nativeName: 'Français', script: 'Latn', dir: 'ltr', indicCode: null, group: 'international' },
  { code: 'de', name: 'German', nativeName: 'Deutsch', script: 'Latn', dir: 'ltr', indicCode: null, group: 'international' },
  { code: 'es', name: 'Spanish', nativeName: 'Español', script: 'Latn', dir: 'ltr', indicCode: null, group: 'international' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', script: 'Latn', dir: 'ltr', indicCode: null, group: 'international' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', script: 'Arab', dir: 'rtl', indicCode: null, group: 'international' },
  { code: 'zh', name: 'Chinese (Simplified)', nativeName: '中文', script: 'Hans', dir: 'ltr', indicCode: null, group: 'international' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', script: 'Jpan', dir: 'ltr', indicCode: null, group: 'international' },
  { code: 'ko', name: 'Korean', nativeName: '한국어', script: 'Kore', dir: 'ltr', indicCode: null, group: 'international' },
];

/** Languages a local Apache-2.0 LLM such as Qwen2.5-7B is documented to handle (still test every pair). */
export const OLLAMA_LANGUAGES = ['en', 'hi', 'fr', 'de', 'es', 'pt', 'ar', 'zh', 'ja', 'ko', 'ur', 'bn'] as const;

export const TRANSLATION_STATUSES = ['NOT_TRANSLATED', 'QUEUED', 'TRANSLATING', 'COMPLETED', 'FAILED', 'NEEDS_REVIEW', 'APPROVED', 'PUBLISHED', 'OUTDATED'] as const;
export type TranslationStatus = (typeof TRANSLATION_STATUSES)[number];

/** Whether an engine can technically translate a pair (the publisher must still test and verify it). */
export function engineSupports(engine: TranslationEngine, source: { indicCode: string | null; code: string }, target: { indicCode: string | null; code: string }, libreLanguages: string[] = []): boolean {
  if (source.code === target.code) return false;
  if (engine === 'INDICTRANS2') return Boolean(source.indicCode && target.indicCode);
  if (engine === 'OLLAMA') return (OLLAMA_LANGUAGES as readonly string[]).includes(source.code) && (OLLAMA_LANGUAGES as readonly string[]).includes(target.code);
  return libreLanguages.includes(source.code) && libreLanguages.includes(target.code);
}

/** Only the publisher's own machine or private network (no paid or third-party service can be configured). */
export function isLocalEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    const h = u.hostname.replace(/^\[|\]$/g, '');
    const ip4 = /^\d+\.\d+\.\d+\.\d+$/.test(h);
    // A single-label name (no dot, e.g. the "translation" container) only resolves inside the
    // server's private Docker network, never on the public internet.
    const containerName = /^[a-z][a-z0-9-]{0,62}$/.test(h) && !ip4;
    return ['http:', 'https:'].includes(u.protocol) && (h === 'localhost' || h === 'host.docker.internal' || h === '::1' || h.endsWith('.local') || containerName || (ip4 && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)));
  } catch {
    return false;
  }
}

// ── Text tools ─────────────────────────────────────────────────

/** Splits text into sentences for the engine (IndicTrans2 works best sentence by sentence). */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/(?<=[.!?।॥؟])\s+/u)) {
    const s = part.trim();
    if (!s) continue;
    // Very long sentences are split at clause boundaries so nothing is truncated by the model.
    if (s.length <= 600) out.push(s);
    else out.push(...(s.match(/[^,;:،]{1,600}[,;:،]?/gu) ?? [s]).map((x) => x.trim()).filter(Boolean));
  }
  return out;
}

/** Zero code points of the decimal digit blocks used in Indian and Arabic scripts. */
const DIGIT_ZEROS = [0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66, 0x0660, 0x06f0, 0x1c50, 0xabf0, 0x1946, 0xff10];
export function toAsciiDigits(s: string): string {
  return s.replace(/\p{Nd}/gu, (c) => {
    const cp = c.codePointAt(0)!;
    const z = DIGIT_ZEROS.find((z0) => cp >= z0 && cp <= z0 + 9);
    return z === undefined ? c : String(cp - z);
  });
}
/** Every number in a text (any script's digits), normalised, sorted. Used to catch changed figures. */
export function numbersIn(s: string): string[] {
  return (toAsciiDigits(s).match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, '')).sort();
}

export interface GlossaryEntry {
  term: string;
  doNotTranslate: boolean;
  /** { hi: "ट्रेडमार्क", "hi~fix": "व्यापार चिह्न|व्यापार मार्क" } — `~fix`: wrong forms replaced by the agreed word. */
  translations: Record<string, string>;
}

const TITLE_SMALL = new Set('a an the and or but nor for so yet of to in on at by as vs via per from with into over amid'.split(' '));

/**
 * Website display of a headline typed in CAPITALS: the house title case used by the other
 * headlines ("Delhi High Court Restrains…"). Names, brands and abbreviations keep the spelling the
 * story uses (TIBCON, DRI, GST). Headlines in normal case and Hindi are returned unchanged; print
 * keeps the capitals as typed.
 */
export function displayHeadline(headline: string, context = ''): string {
  const clean = headline.replace(/\u00AD/g, ''); // soft hyphens pasted from other sites split words
  const normal = unshout(clean, context);
  if (normal === clean) return clean;
  let first = true;
  return normal.replace(/[\p{L}\p{N}][\p{L}\p{N}'’.&-]*|[:—–]/gu, (w) => {
    if (/^[:—–]$/.test(w)) { first = true; return w; }
    const startOfPart = first;
    first = false;
    if (!startOfPart && TITLE_SMALL.has(w)) return w;
    // Each part of "court-ordered" / "TIBCON-tepcon"; a part with capitals is a name or abbreviation.
    return w.split('-').map((p) => (!p || p !== p.toLowerCase() ? p : p[0]!.toUpperCase() + p.slice(1))).join('-');
  });
}

/** Key under which a glossary entry lists the wrong renderings to replace for one language. */
export const glossaryFixKey = (lang: string) => `${lang}~fix`;

const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasTerm = (source: string, term: string) => new RegExp(`(^|[^\\p{L}])${escapeRe(term)}($|[^\\p{L}])`, 'iu').test(source);

/**
 * Puts the agreed word in place of known wrong renderings (only when the original contains the
 * term). The engine is never given mixed-language input: that was tested and garbles sentences.
 */
export function applyGlossaryFixes(source: string, output: string, target: string, glossary: GlossaryEntry[] = []): string {
  let out = output;
  // Longer terms first, so "Delhi High Court" wins over "High Court".
  for (const g of [...glossary].sort((a, b) => b.term.length - a.term.length)) {
    const want = g.doNotTranslate ? null : g.translations[target];
    const wrong = (g.translations[glossaryFixKey(target)] ?? '').split('|').map((x) => x.trim()).filter((x) => x && x !== want);
    if (!want || !wrong.length || !hasTerm(source, g.term)) continue;
    // Whole words only: fixing "रेड" must never touch "क्रेडिट".
    for (const w of wrong.sort((a, b) => b.length - a.length)) out = out.replace(new RegExp(`(?<![\\p{L}\\p{M}])${escapeRe(w)}(?![\\p{L}\\p{M}])`, 'gu'), want);
  }
  return target === 'en' ? out : joinInitials(out);
}

/** "डी. आर. आई." → "डीआरआई": Hindi papers write abbreviations without dots. */
export function joinInitials(text: string): string {
  return text.replace(/(?<![\p{L}\p{M}])((?:[\u0900-\u097F]{1,3}\.\s?){2,})/gu, (m) => {
    const parts = m.trim().split('.').map((x) => x.trim()).filter(Boolean);
    return parts.every((x) => x.length <= 3) ? parts.join('') + (/\s$/.test(m) ? ' ' : '') : m;
  });
}

const SMALL_WORDS = new Set(('a an the and or but nor for so yet of to in on at by as is it its be are was were has have had not no new big top all two one up out off via per vs over into from with amid after than that this who how why what when ' +
  'war law ban row man men son kid gas oil tax act set cut hit win end age pay job bid cop mob raw low run ran get got put say own may can due day key six ten few far bad hot sex old far air sea war fan app web bus car van fee use let bar arm leg eye box cap mix lab ads').split(' '));

/**
 * Headlines typed in CAPITALS are read by the translation engine as names and spelt out in Hindi
 * letters ("रेड ट्रिगर्स मल्टी-स्टेट प्रोब"). Shouting text is put into normal case first; each word
 * takes the spelling it has elsewhere in the story (names, brands, abbreviations stay right), short
 * unknown words in capitals stay capitals (DRI, IPR, GI), everything else is lower case.
 */
export function unshout(text: string, context = ''): string {
  const letters = text.match(/\p{L}/gu) ?? [];
  const upper = letters.filter((c) => c !== c.toLowerCase()).length;
  if (letters.length < 8 || upper / letters.length < 0.8 || text.trim().split(/\s+/).length < 3) return text;
  // How each word is written elsewhere (not at the start of a sentence), most frequent form wins.
  const forms = new Map<string, Map<string, number>>();
  const re = /[\p{L}\p{N}][\p{L}\p{N}'’.&-]*[\p{L}\p{N}]|\p{L}/gu;
  for (const m of context.matchAll(re)) {
    const before = context.slice(Math.max(0, m.index! - 3), m.index).trim();
    if (!before || /[.!?:"“]$/.test(before)) continue;
    const w = m[0];
    const k = w.toLowerCase();
    const f = forms.get(k) ?? new Map<string, number>();
    f.set(w, (f.get(w) ?? 0) + 1);
    forms.set(k, f);
  }
  const best = (k: string) => {
    const f = forms.get(k);
    return f ? [...f.entries()].sort((a, b) => b[1] - a[1])[0]![0] : null;
  };
  const fix = (w: string): string => {
    const k = w.toLowerCase();
    const known = best(k);
    if (known) return known;
    if (w.includes('-')) return w.split('-').map(fix).join('-'); // "98.51-CRORE" → "98.51-crore"
    if (/\p{N}/u.test(w)) return w; // model numbers and codes
    // Short words in capitals are abbreviations (DRI, IPR, GI, GST), except ordinary short words.
    if (w.length <= 3 && !SMALL_WORDS.has(k)) return w;
    return k;
  };
  let out = text.replace(re, (w) => fix(w));
  // Capital letter at the start and after a colon or full stop.
  out = out.replace(/(^|[:.!?]\s+)(\p{Ll})/gu, (_m, a: string, c: string) => a + c.toUpperCase());
  return out;
}

/**
 * Checks a translation against its source: numbers must survive, quotations must not disappear,
 * and glossary terms must appear as agreed. Returns warnings for the reviewer (nothing is changed).
 */
export function checkTranslation(source: string, output: string, target: string, glossary: GlossaryEntry[] = []): string[] {
  const w: string[] = [];
  const a = numbersIn(source), b = numbersIn(output);
  if (a.join('|') !== b.join('|')) {
    const missing = a.filter((n) => !b.includes(n));
    const extra = b.filter((n) => !a.includes(n));
    w.push(`Numbers differ from the original${missing.length ? ` — missing: ${[...new Set(missing)].join(', ')}` : ''}${extra.length ? ` — added: ${[...new Set(extra)].join(', ')}` : ''}. Check every figure.`);
  }
  const quotes = (s: string) => (s.match(/["“”«»「」『』]/g) ?? []).length;
  if (quotes(source) > 0 && quotes(output) < quotes(source)) w.push('Some quotation marks are missing — check that every quote and its attribution survived.');
  const lower = output.toLowerCase();
  for (const g of glossary) {
    if (!hasTerm(source, g.term)) continue;
    const want = g.doNotTranslate ? g.term : g.translations[target];
    if (want && !lower.includes(want.toLowerCase())) w.push(`Glossary: “${g.term}” should appear as “${want}”.`);
  }
  if (output.trim().length < source.trim().length * 0.25) w.push('The translation is much shorter than the original — something may have been left out.');
  return w;
}

// ── Engine clients (plain HTTP to servers the publisher runs) ──

export interface EngineConfig {
  engine: TranslationEngine;
  endpoint: string;
  /** Ollama model name (e.g. qwen2.5:7b). */
  model?: string;
}

async function post<T>(url: string, body: unknown, timeoutMs: number): Promise<T> {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`Translation server answered HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return (await r.json()) as T;
}

/**
 * Translates sentences with one engine. Output has exactly one item per input, or it throws
 * (an incomplete translation is never stored as if complete).
 */
export async function translateSentences(cfg: EngineConfig, sentences: string[], source: SiteLanguageDef, target: SiteLanguageDef, timeoutMs = 600_000): Promise<{ out: string[]; model: string }> {
  if (!isLocalEndpoint(cfg.endpoint)) throw new Error('Only a translation server on this computer or the office network may be used (no paid or external services).');
  if (!sentences.length) return { out: [], model: cfg.model ?? cfg.engine };
  const base = cfg.endpoint.replace(/\/$/, '');
  let out: string[];
  let model: string = cfg.engine;
  if (cfg.engine === 'INDICTRANS2') {
    if (!source.indicCode || !target.indicCode) throw new Error(`IndicTrans2 does not support ${source.name} → ${target.name}`);
    const r = await post<{ translations: string[]; model?: string }>(`${base}/translate`, { src_lang: source.indicCode, tgt_lang: target.indicCode, sentences }, timeoutMs);
    out = r.translations;
    model = r.model ?? 'IndicTrans2';
  } else if (cfg.engine === 'LIBRETRANSLATE') {
    const r = await post<{ translatedText: string[] | string }>(`${base}/translate`, { q: sentences, source: source.code, target: target.code, format: 'text' }, timeoutMs);
    out = Array.isArray(r.translatedText) ? r.translatedText : [r.translatedText];
    model = 'LibreTranslate/Argos';
  } else {
    if (!cfg.model) throw new Error('Choose a local model for Ollama translation');
    const prompt = `Translate each item of the JSON array from ${source.name} into ${target.name}${target.script !== 'Latn' ? ` (${target.nativeName} script)` : ''}.
Translate faithfully, as a newspaper translator: keep every name, number, date, place, organisation, quotation and attribution exactly; add nothing, remove nothing, do not summarise or explain.
Return ONLY a JSON object {"items": [...]} with exactly ${sentences.length} strings in the same order.

${JSON.stringify(sentences)}`;
    const r = await post<{ response?: string }>(`${base}/api/generate`, { model: cfg.model, prompt, stream: false, format: 'json', options: { temperature: 0 } }, timeoutMs);
    let items: unknown;
    try {
      items = (JSON.parse(r.response ?? '{}') as { items?: unknown }).items;
    } catch {
      items = null;
    }
    out = Array.isArray(items) ? items.map((x) => String(x)) : [];
    model = cfg.model;
  }
  if (out.length !== sentences.length || out.some((x) => typeof x !== 'string')) throw new Error(`Incomplete translation from ${cfg.engine} (${out.length} of ${sentences.length} sentences). Nothing was saved.`);
  return { out: out.map((x) => x.trim()), model };
}

// ── Subtitles (SRT / WebVTT) ───────────────────────────────────

export interface Cue {
  start: number; // seconds
  end: number;
  text: string;
}
const ts = (s: string) => {
  const m = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/.exec(s.trim());
  if (!m) return NaN;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]!.padEnd(3, '0')) / 1000;
};
/** Parses SRT or WebVTT text into cues (throws on files with no valid cue). */
export function parseSubtitles(text: string): Cue[] {
  const cues: Cue[] = [];
  const blocks = text.replace(/\r/g, '').replace(/^﻿/, '').split(/\n{2,}/);
  for (const b of blocks) {
    const lines = b.split('\n').filter((l) => l.trim() !== '');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, c] = lines[i]!.split('-->');
    const start = ts(a ?? ''), end = ts((c ?? '').trim().split(/\s+/)[0] ?? '');
    const body = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').trim();
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && body) cues.push({ start, end, text: body });
  }
  if (!cues.length) throw new Error('No subtitle cues found (expected SRT or WebVTT).');
  return cues.sort((x, y) => x.start - y.start);
}
const fmt = (t: number, sep: '.' | ',') => {
  const ms = Math.round(t * 1000);
  const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000), s = Math.floor((ms % 60_000) / 1000), r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(r).padStart(3, '0')}`;
};
export function toWebVtt(cues: Cue[]): string {
  return `WEBVTT\n\n${cues.map((c, i) => `${i + 1}\n${fmt(c.start, '.')} --> ${fmt(c.end, '.')}\n${c.text}`).join('\n\n')}\n`;
}
export function toSrt(cues: Cue[]): string {
  return `${cues.map((c, i) => `${i + 1}\n${fmt(c.start, ',')} --> ${fmt(c.end, ',')}\n${c.text}`).join('\n\n')}\n`;
}

/** Website interface words for translated languages (source: English). Translated and reviewed like content. */
export const UI_STRINGS_EN = {
  home: 'Home',
  latest: 'Latest news',
  topStories: 'Top stories',
  search: 'Search',
  searchPlaceholder: 'Search news',
  readMore: 'Read more',
  published: 'Published',
  updated: 'Updated',
  related: 'Related stories',
  videos: 'Videos',
  photos: 'Photos',
  share: 'Share',
  noStories: 'No stories in this language yet.',
  translatedNotice: 'This article was translated from the original with the help of a machine translation system and checked by our editors.',
  autoTranslatedNotice: 'This article was translated automatically by a machine translation system and has not been reviewed by our editors. It may contain errors.',
  pendingNotice: 'This story is still being translated. The original is shown for now.',
  readOriginal: 'Read the original',
  outdatedNotice: 'The original article has been updated since this translation was published.',
  epaperNote: 'The e-paper is available in English and Hindi.',
  results: 'Results',
  noResults: 'Nothing found.',
  sections: 'Sections',
  language: 'Language',
  subtitles: 'Subtitles',
} as const;
export type UiStringKey = keyof typeof UI_STRINGS_EN;
