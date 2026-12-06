import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { isIP } from 'node:net';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { grammar, seo, summarise, type SeoInput } from './text-tools.js';

/**
 * Editorial assistance at zero cost (publisher's rule, 2026-11-28: free AI only).
 *
 * Built in, deterministic, always available — no model, no network:
 *   · duplicate / near-duplicate story detection (word-pair shingles, Jaccard similarity)
 *   · tag suggestions (existing tags that appear in the story)
 *   · section suggestions (word statistics of each section's recent stories)
 *
 * Optional, OFF by default: a LOCAL open-source model served by Ollama on the publisher's own
 * machine (e.g. llama3.2 / qwen2.5, licences per model). Only loopback or private-network
 * addresses are accepted, so no paid or third-party API can be configured. It only SUGGESTS
 * headlines from the story text; it never publishes, approves or edits anything.
 */
const STOP = new Set(
  'a an the and or but of to in on at by for with from as is are was were be been it its this that these those he she they we you i his her their our not no so if then than into over after before about up down out more most also has have had will would can could may might said says say per new'.split(' ').concat('का की के है में और से को ने पर यह कि एक भी लिए तो था थी हैं गया गई कहा बताया इस उस जो वह हो रहा रही करने किया कर साथ बाद तक'.split(' ')),
);
export const tokens = (s: string) => (s.toLowerCase().normalize('NFC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((t) => t.length > 1 && !STOP.has(t));
const shingles = (t: string[]) => new Set(t.slice(0, -1).map((w, i) => `${w} ${t[i + 1]}`));
const jaccard = (a: Set<string>, b: Set<string>) => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / (a.size + b.size - n);
};
const plain = (body: unknown): string => {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return;
    const o = n as { text?: string; content?: unknown[] };
    if (typeof o.text === 'string') out.push(o.text);
    o.content?.forEach(walk);
  };
  walk(body);
  return out.join(' ');
};

export interface AiPolicy {
  enabled: boolean;
  /** 'ollama' (Ollama's /api/generate) or 'openai' (OpenAI-compatible /v1/chat/completions, e.g. llama.cpp server). */
  api?: 'ollama' | 'openai';
  endpoint: string;
  model: string;
  /** Local vision model for caption suggestions (e.g. qwen2.5vl:7b — Apache-2.0). */
  visionModel: string;
  /** Local speech-to-text server (OpenAI-compatible /v1/audio/transcriptions, e.g. faster-whisper / whisper.cpp). */
  transcription: { enabled: boolean; endpoint: string; model: string };
}
const DEFAULT_AI: AiPolicy = {
  enabled: false,
  endpoint: 'http://127.0.0.1:11434',
  model: 'llama3.2:3b', // Llama 3.2 Community Licence (commercial use allowed; English + Hindi); fits the 8 GB server. qwen2.5:7b (Apache-2.0) on a bigger machine.
  visionModel: 'qwen2.5vl:7b', // Apache-2.0 (verified)
  transcription: { enabled: false, endpoint: 'http://127.0.0.1:8000', model: 'Systran/faster-whisper-small' },
};

@Injectable()
export class AssistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  /** Duplicates, tag suggestions and section suggestions for a story (saved or not). */
  async check(dto: { articleId?: string; language: 'en' | 'hi'; headline: string; text: string }) {
    const self = dto.articleId ? await this.prisma.article.findUnique({ where: { id: dto.articleId }, select: { id: true, storyGroupId: true } }) : null;
    const docTokens = tokens(`${dto.headline} ${dto.text}`);
    const docSh = shingles(tokens(dto.text));
    const headTok = new Set(tokens(dto.headline));
    const recent = await this.prisma.article.findMany({
      where: { language: dto.language, ...(self ? { id: { not: self.id } } : {}), status: { notIn: ['ARCHIVED'] } },
      orderBy: { updatedAt: 'desc' },
      take: 600,
      select: { id: true, headline: true, summary: true, body: true, status: true, storyGroupId: true, categoryId: true, publishedAt: true, updatedAt: true },
    });
    const duplicates = recent
      .filter((a) => !self?.storyGroupId || a.storyGroupId !== self.storyGroupId)
      .map((a) => {
        const body = jaccard(docSh, shingles(tokens(plain(a.body))));
        const head = jaccard(headTok, new Set(tokens(a.headline)));
        return { id: a.id, headline: a.headline, status: a.status, date: a.publishedAt ?? a.updatedAt, bodySimilarity: Math.round(body * 100), headlineSimilarity: Math.round(head * 100) };
      })
      .filter((d) => d.bodySimilarity >= 30 || d.headlineSimilarity >= 60)
      .sort((a, b) => b.bodySimilarity + b.headlineSimilarity - (a.bodySimilarity + a.headlineSimilarity))
      .slice(0, 5);

    // Tags: existing tags whose name occurs in the story.
    const text = ` ${docTokens.join(' ')} `;
    const tags = (await this.prisma.tag.findMany({ where: { language: dto.language }, select: { id: true, name: true }, take: 2000 }))
      .map((t) => {
        const phrase = tokens(t.name).join(' ');
        if (!phrase) return null;
        const hits = text.split(` ${phrase} `).length - 1;
        return hits ? { id: t.id, name: t.name, hits } : null;
      })
      .filter((x): x is { id: string; name: string; hits: number } => Boolean(x))
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 8);

    // Sections: word statistics of each section's recent stories (multinomial naive-Bayes-like score).
    const byCat = new Map<string, Map<string, number>>();
    for (const a of recent.filter((x) => ['PUBLISHED', 'APPROVED', 'SCHEDULED'].includes(x.status))) {
      const m = byCat.get(a.categoryId) ?? new Map<string, number>();
      for (const t of tokens(`${a.headline} ${a.summary ?? ''} ${plain(a.body).slice(0, 2000)}`)) m.set(t, (m.get(t) ?? 0) + 1);
      byCat.set(a.categoryId, m);
    }
    const uniq = [...new Set(docTokens)];
    const scored = [...byCat.entries()].map(([cid, m]) => {
      const total = [...m.values()].reduce((x, y) => x + y, 0) + m.size + 1;
      return { categoryId: cid, score: uniq.reduce((s, t) => s + Math.log(((m.get(t) ?? 0) + 1) / total), 0), overlap: uniq.filter((t) => m.has(t)).length };
    });
    const best = scored.sort((a, b) => b.score - a.score).filter((x) => x.overlap >= 2).slice(0, 3);
    const names = new Map((await this.prisma.categoryTranslation.findMany({ where: { categoryId: { in: best.map((b) => b.categoryId) }, language: dto.language }, select: { categoryId: true, name: true } })).map((c) => [c.categoryId, c.name]));
    const categories = best.map((b) => ({ id: b.categoryId, name: names.get(b.categoryId) ?? b.categoryId, sharedWords: b.overlap }));
    return { duplicates, tags, categories, method: 'Built-in text statistics (no AI service, no data leaves the server).' };
  }

  // ── Optional local model ─────────────────────────────────
  async policy(): Promise<AiPolicy> {
    const s = await this.prisma.systemSetting.findUnique({ where: { key: 'ai.policy' } });
    const v = (s?.value as Partial<AiPolicy> | null) ?? {};
    return { ...DEFAULT_AI, ...v, transcription: { ...DEFAULT_AI.transcription, ...(v.transcription ?? {}) } };
  }

  /** Only the publisher's own machine or private network: no third-party or paid endpoint can be set. */
  assertLocal(endpoint: string) {
    let u: URL;
    try {
      u = new URL(endpoint);
    } catch {
      throw new BadRequestException({ message: 'Enter the address of the local model server, e.g. http://127.0.0.1:11434', code: 'INVALID_ENDPOINT' });
    }
    const h = u.hostname.replace(/^\[|\]$/g, '');
    const priv = h === 'localhost' || h === 'host.docker.internal' || h === '::1' || (isIP(h) === 4 && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) || h.endsWith('.local') || /^[a-z][a-z0-9-]{0,40}$/.test(h); // a single-label name is a service on this server's private network (e.g. ollama)
    if (!['http:', 'https:'].includes(u.protocol) || !priv) throw new BadRequestException({ message: 'Only a model running on this computer or the office network can be used (free AI only — no paid or external AI services).', code: 'NOT_LOCAL' });
  }

  async setPolicy(dto: Omit<Partial<AiPolicy>, 'transcription'> & { transcription?: Partial<AiPolicy['transcription']> }, u: AuthenticatedUser) {
    const cur = await this.policy();
    const defined = <T extends object>(o: T | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) as Partial<T>;
    const { transcription, ...rest } = dto;
    const next: AiPolicy = { ...cur, ...defined(rest), transcription: { ...cur.transcription, ...defined(transcription) } };
    this.assertLocal(next.endpoint);
    this.assertLocal(next.transcription.endpoint);
    for (const m of [next.model, next.visionModel, next.transcription.model]) if (!/^[\w.:/-]{1,80}$/.test(m)) throw new BadRequestException({ message: 'Invalid model name', code: 'INVALID_MODEL' });
    if ([next.model, next.visionModel].some((m) => /^qwen2\.5(-?vl)?:(0\.5|1\.5|3)b/i.test(m))) throw new BadRequestException({ message: 'Qwen2.5 3B and smaller carry the qwen-research licence (not for commercial use). Use qwen2.5:7b / qwen2.5vl:7b (Apache-2.0).', code: 'MODEL_LICENCE' });
    await this.prisma.systemSetting.upsert({ where: { key: 'ai.policy' }, create: { key: 'ai.policy', value: next as never, updatedById: u.id }, update: { value: next as never, updatedById: u.id } });
    await this.audit.log({ action: 'settings.ai', actorId: u.id, entityType: 'SystemSetting', entityId: 'ai.policy', metadata: next as never });
    return next;
  }

  async status() {
    const p = await this.policy();
    const tr = p.transcription.enabled ? await fetch(`${p.transcription.endpoint.replace(/\/$/, '')}/v1/models`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok).catch(() => false) : false;
    const base = { ...p, transcriptionReachable: tr };
    if (!p.enabled) return { ...base, reachable: false, models: [] as string[] };
    try {
      if (p.api === 'openai') {
        const r = await fetch(`${p.endpoint.replace(/\/$/, '')}/v1/models`, { signal: AbortSignal.timeout(3000) });
        const j = (await r.json()) as { data?: { id: string }[] };
        return { ...base, reachable: r.ok, models: (j.data ?? []).map((m) => m.id) };
      }
      const r = await fetch(`${p.endpoint.replace(/\/$/, '')}/api/tags`, { signal: AbortSignal.timeout(3000) });
      const j = (await r.json()) as { models?: { name: string }[] };
      return { ...base, reachable: r.ok, models: (j.models ?? []).map((m) => m.name) };
    } catch {
      return { ...base, reachable: false, models: [] as string[] };
    }
  }

  /** Headline suggestions from the story text only. Suggestions, never edits. */
  async headlines(dto: { language: 'en' | 'hi'; headline: string; text: string }, u: AuthenticatedUser) {
    const p = await this.policy();
    if (!p.enabled) throw new ConflictException({ message: 'The optional local AI assistant is switched off. Everything else works without it.', code: 'AI_DISABLED' });
    this.assertLocal(p.endpoint);
    const prompt = `${dto.language === 'hi' ? 'Write in Hindi (Devanagari).' : 'Write in English.'} Suggest 3 short newspaper headlines for the story below. Use ONLY facts stated in the story; do not add names, numbers or claims. One headline per line, no numbering.\n\nCurrent headline: ${dto.headline.slice(0, 300)}\n\nStory:\n${dto.text.slice(0, 6000)}`;
    const out = await this.generate(p, p.model, prompt, { options: { temperature: 0.3 } }, 120_000);
    const suggestions = out.split('\n').map((l) => l.replace(/^[\s\-*\d.)"]+|["\s]+$/g, '').trim()).filter((l) => l.length > 5 && l.length < 160).slice(0, 3);
    await this.audit.log({ action: 'assist.ai.headlines', actorId: u.id, entityType: 'Assist', entityId: 'headlines', metadata: { model: p.model, count: suggestions.length } });
    return { suggestions, model: p.model, notice: 'AI suggestions — check every fact against the story before using one.' };
  }

  // ── Built-in writing aids (always available, no model) ──
  grammar(dto: { language: 'en' | 'hi'; headline: string; text: string }) {
    const issues = grammar(dto.language, dto.headline, dto.text);
    return { issues, method: 'Built-in grammar and style checks (no AI service). They only point things out; nothing is changed automatically.' };
  }
  summary(dto: { language: 'en' | 'hi'; text: string; sentences?: number }) {
    const picked = summarise(dto.language, dto.text, Math.min(4, Math.max(1, dto.sentences ?? 2)));
    return { summary: picked.join(' '), sentences: picked, method: 'Built from the story’s own sentences (nothing reworded, so nothing can be invented). Edit before use.' };
  }
  seo(dto: SeoInput) {
    return seo(dto);
  }

  // ── Optional local model: shared call ──
  async generate(p: AiPolicy, model: string, prompt: string, extra: Record<string, unknown> = {}, timeoutMs = 120_000) {
    this.assertLocal(p.endpoint);
    if (p.api === 'openai') {
      // OpenAI-compatible server on our own machine (llama.cpp): the model's own chat template is applied.
      const o = (extra['options'] ?? {}) as { temperature?: number; num_predict?: number };
      try {
        const r = await fetch(`${p.endpoint.replace(/\/$/, '')}/v1/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], temperature: o.temperature ?? 0.2, ...(o.num_predict ? { max_tokens: o.num_predict } : {}), ...(extra['format'] === 'json' ? { response_format: { type: 'json_object' } } : {}) }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return ((await r.json()) as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? '';
      } catch (e) {
        throw new ServiceUnavailableException({ message: `The local AI assistant is not reachable (${(e as Error).message}). Everything else works without it.`, code: 'AI_UNAVAILABLE' });
      }
    }
    try {
      const r = await fetch(`${p.endpoint.replace(/\/$/, '')}/api/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, prompt, stream: false, options: { temperature: 0.2 }, ...extra }), signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return ((await r.json()) as { response?: string }).response ?? '';
    } catch (e) {
      throw new ServiceUnavailableException({ message: `The local AI assistant is not reachable (${(e as Error).message}). Everything else works without it.`, code: 'AI_UNAVAILABLE' });
    }
  }
  async requireAi() {
    const p = await this.policy();
    if (!p.enabled) throw new ConflictException({ message: 'The optional local AI assistant is switched off (Settings → AI assistance). Everything else works without it.', code: 'AI_DISABLED' });
    return p;
  }

  /**
   * Hindi ↔ English translation DRAFT of a story by the local model. Returned to the editor, who
   * creates the other-language version from it; it must be fully checked by a human before approval.
   */
  async translate(dto: { from: 'en' | 'hi'; headline: string; summary?: string | null; paragraphs: string[] }, u: AuthenticatedUser) {
    const p = await this.requireAi();
    const to = dto.from === 'en' ? 'hi' : 'en';
    const paragraphs = dto.paragraphs.map((x) => x.trim()).filter(Boolean).slice(0, 60);
    if (!paragraphs.length) throw new BadRequestException({ message: 'The story has no text to translate', code: 'EMPTY' });
    const src = { headline: dto.headline, summary: dto.summary ?? '', paragraphs };
    const prompt = `Translate this news story from ${dto.from === 'en' ? 'English' : 'Hindi'} into ${to === 'hi' ? 'Hindi (Devanagari script, standard newspaper Hindi)' : 'English (Indian newspaper style)'}.
Translate faithfully: keep every name, number, date, quotation and fact exactly; add nothing, remove nothing, do not summarise.
Return ONLY JSON with the same keys: {"headline": string, "summary": string, "paragraphs": [string, ...]} with exactly ${paragraphs.length} paragraphs in the same order.

${JSON.stringify(src)}`;
    const raw = await this.generate(p, p.model, prompt, { format: 'json' }, 300_000);
    let out: { headline?: unknown; summary?: unknown; paragraphs?: unknown };
    try {
      out = JSON.parse(raw);
    } catch {
      throw new ServiceUnavailableException({ message: 'The local model did not return a usable translation. Try again or translate by hand.', code: 'AI_BAD_OUTPUT' });
    }
    const paras = Array.isArray(out.paragraphs) ? out.paragraphs.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
    if (typeof out.headline !== 'string' || !out.headline.trim() || paras.length !== paragraphs.length)
      throw new ServiceUnavailableException({ message: `The translation was incomplete (${paras.length} of ${paragraphs.length} paragraphs). Try again or translate by hand.`, code: 'AI_INCOMPLETE' });
    // Numbers must survive translation unchanged (Devanagari digits are accepted as equivalents).
    const digits = (s: string) => (s.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d))).match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, '')).sort().join('|');
    const numberWarning = digits([dto.headline, ...paragraphs].join(' ')) !== digits([out.headline, ...paras].join(' ')) ? 'Some numbers differ from the original. Check every figure.' : null;
    await this.audit.log({ action: 'assist.ai.translate', actorId: u.id, entityType: 'Assist', entityId: 'translate', metadata: { model: p.model, from: dto.from, to, paragraphs: paragraphs.length } });
    return {
      language: to,
      headline: out.headline.trim().slice(0, 300),
      summary: typeof out.summary === 'string' ? out.summary.trim().slice(0, 600) : '',
      paragraphs: paras.map((x) => x.trim()),
      model: p.model,
      warnings: [numberWarning].filter(Boolean),
      notice: 'Machine translation DRAFT by a local model. A fluent editor must check every sentence, name and figure before it is approved.',
    };
  }

  /** Caption suggestions for a library photo from a local vision model: only what is visible, never who. */
  async caption(dto: { mediaId: string; language: 'en' | 'hi' }, u: AuthenticatedUser) {
    const p = await this.requireAi();
    const m = await this.prisma.media.findUnique({ where: { id: dto.mediaId } });
    if (!m || m.kind !== 'IMAGE' || m.scope !== 'LIBRARY') throw new BadRequestException({ message: 'Choose a photo from the media library', code: 'NOT_A_PHOTO' });
    // The photo pipeline may swap the web version while we read it: read again once if so.
    const read = async () => {
      const cur = await this.prisma.media.findUnique({ where: { id: dto.mediaId } });
      const key = ((cur?.renditions ?? {}) as { web?: { key: string } }).web?.key;
      if (!key) throw new ConflictException({ message: 'The photo is still being processed', code: 'NOT_READY' });
      const chunks: Buffer[] = [];
      for await (const c of await this.storage.get('media', key)) chunks.push(Buffer.from(c as Buffer));
      return chunks;
    };
    const chunks = await read().catch(async (e) => {
      if (e instanceof ConflictException) throw e;
      return read();
    });
    const prompt = `${dto.language === 'hi' ? 'Answer in Hindi (Devanagari).' : 'Answer in English.'} Suggest 2 short, factual newspaper photo captions (max 20 words each) describing ONLY what is visible in the photo: the scene, objects, actions, setting. Do NOT name or identify any person, do not guess places, dates, causes or emotions, and do not invent anything. One caption per line, no numbering.`;
    const out = await this.generate(p, p.visionModel, prompt, { images: [Buffer.concat(chunks).toString('base64')] }, 180_000);
    const suggestions = out.split('\n').map((l) => l.replace(/^[\s\-*\d.)"]+|["\s]+$/g, '').trim()).filter((l) => l.length > 5 && l.length < 220).slice(0, 2);
    await this.audit.log({ action: 'assist.ai.caption', actorId: u.id, entityType: 'Media', entityId: dto.mediaId, metadata: { model: p.visionModel } });
    return { suggestions, model: p.visionModel, notice: 'AI caption ideas describe only what is visible. Add who, where and when yourself, from your own reporting.' };
  }
}
