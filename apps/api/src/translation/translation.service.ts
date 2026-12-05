import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  Prisma,
  SUBJECT_TYPES,
  autoTranslateSweep,
  engineConfig,
  languageDef,
  translateFields,
  translationSettings,
  translationSource,
  type Para,
  type SubjectType,
  type TFields,
  type TranslationSettings,
} from '@trieagle/database';
import { EPAPER_LANGUAGES, engineSupports, isLocalEndpoint, parseSubtitles, type Cue, type TranslationEngine } from '@trieagle/shared';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { ArticlesService } from '../articles/articles.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { publicCache } from '../public-site/public-cache.js';

const NATIVE = EPAPER_LANGUAGES as readonly string[]; // en, hi — the newsroom's own languages
const ENGINES: TranslationEngine[] = ['INDICTRANS2', 'LIBRETRANSLATE', 'OLLAMA'];
const SAMPLE = {
  en: 'The state government announced 40 new buses for Mumbai on Monday, the transport minister said.',
  hi: 'परिवहन मंत्री ने कहा कि राज्य सरकार ने सोमवार को मुंबई के लिए 40 नई बसों की घोषणा की।',
} as Record<string, string>;

/**
 * Website translation: languages, engines, pairs (tested + verified before use), glossary,
 * translation requests, human review, approval and publication. Free self-hosted engines only.
 * The e-newspaper is NOT translated here: it stays English/Hindi with its own issues and PDFs.
 */
@Injectable()
export class TranslationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly articles: ArticlesService,
  ) {}

  // ── Settings & engines ──
  settings() {
    return translationSettings(this.prisma);
  }
  async setSettings(dto: { engines?: Partial<{ INDICTRANS2: Partial<TranslationSettings['engines']['INDICTRANS2']>; LIBRETRANSLATE: Partial<{ enabled: boolean; endpoint: string }>; OLLAMA: Partial<TranslationSettings['engines']['OLLAMA']> }>; review?: Partial<TranslationSettings['review']>; auto?: Partial<TranslationSettings['auto']> }, u: AuthenticatedUser) {
    const cur = await this.settings();
    const def = <T extends object>(o: T | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) as Partial<T>;
    const next: TranslationSettings = {
      engines: {
        INDICTRANS2: { ...cur.engines.INDICTRANS2, ...def(dto.engines?.INDICTRANS2) },
        LIBRETRANSLATE: { ...cur.engines.LIBRETRANSLATE, ...def(dto.engines?.LIBRETRANSLATE) },
        OLLAMA: { ...cur.engines.OLLAMA, ...def(dto.engines?.OLLAMA) },
      },
      review: { ...cur.review, ...def(dto.review) },
      auto: { ...cur.auto, ...def(dto.auto) },
    };
    for (const e of [next.engines.INDICTRANS2.endpoint, next.engines.LIBRETRANSLATE.endpoint])
      if (!isLocalEndpoint(e)) throw new BadRequestException({ message: 'Only a translation server on this computer or the office network can be used (free, self-hosted — no paid or external services).', code: 'NOT_LOCAL' });
    if (/^qwen2\.5:(0\.5|1\.5|3)b/i.test(next.engines.OLLAMA.model)) throw new BadRequestException({ message: 'Qwen2.5 0.5B/1.5B/3B carry the qwen-research licence (not for commercial use). Use qwen2.5:7b (Apache-2.0) or another model whose licence allows commercial use.', code: 'MODEL_LICENCE' });
    await this.prisma.systemSetting.upsert({ where: { key: 'translation.settings' }, create: { key: 'translation.settings', value: next as never, updatedById: u.id }, update: { value: next as never, updatedById: u.id } });
    await this.audit.log({ action: 'translation.settings', actorId: u.id, entityType: 'SystemSetting', entityId: 'translation.settings', metadata: { engines: Object.fromEntries(ENGINES.map((e) => [e, next.engines[e].enabled])), autoPublish: next.auto.enabled } });
    publicCache.bump();
    return next;
  }
  /** Records the licence of the LibreTranslate/Argos models in use — required before any of its pairs can be used. */
  async recordLibreLicence(dto: { name: string; note: string }, u: AuthenticatedUser) {
    const s = await this.settings();
    const licence = { name: dto.name.trim(), note: dto.note.trim(), recordedBy: u.displayName, recordedAt: new Date().toISOString() };
    if (/\b(nc|non[- ]?commercial)\b/i.test(licence.name)) throw new BadRequestException({ message: 'A non-commercial licence cannot be used for the commercial TRIEAGLE TIMES website.', code: 'MODEL_LICENCE' });
    const next = { ...s, engines: { ...s.engines, LIBRETRANSLATE: { ...s.engines.LIBRETRANSLATE, licence } } };
    await this.prisma.systemSetting.upsert({ where: { key: 'translation.settings' }, create: { key: 'translation.settings', value: next as never, updatedById: u.id }, update: { value: next as never, updatedById: u.id } });
    await this.audit.log({ action: 'translation.licence.record', actorId: u.id, entityType: 'SystemSetting', entityId: 'translation.settings', metadata: licence });
    return next;
  }
  /** Reachability of each engine (never throws). */
  async engineStatus() {
    const s = await this.settings();
    const ping = async (url: string) => fetch(url, { signal: AbortSignal.timeout(3000) }).then(async (r) => ({ ok: r.ok, body: r.ok ? await r.json().catch(() => null) : null })).catch(() => ({ ok: false, body: null }));
    const ai = (await this.prisma.systemSetting.findUnique({ where: { key: 'ai.policy' } }))?.value as { endpoint?: string } | undefined;
    const it = s.engines.INDICTRANS2.enabled ? await ping(`${s.engines.INDICTRANS2.endpoint.replace(/\/$/, '')}/health`) : null;
    const lt = s.engines.LIBRETRANSLATE.enabled ? await ping(`${s.engines.LIBRETRANSLATE.endpoint.replace(/\/$/, '')}/languages`) : null;
    const ol = s.engines.OLLAMA.enabled && ai?.endpoint ? await ping(`${ai.endpoint.replace(/\/$/, '')}/api/tags`) : null;
    return {
      INDICTRANS2: { enabled: s.engines.INDICTRANS2.enabled, reachable: Boolean(it?.ok), info: it?.body ?? null, licence: 'MIT (AI4Bharat IndicTrans2 checkpoints, verified)' },
      LIBRETRANSLATE: { enabled: s.engines.LIBRETRANSLATE.enabled, reachable: Boolean(lt?.ok), languages: Array.isArray(lt?.body) ? (lt!.body as { code: string }[]).map((l) => l.code) : [], licence: s.engines.LIBRETRANSLATE.licence ? `${s.engines.LIBRETRANSLATE.licence.name} (recorded by ${s.engines.LIBRETRANSLATE.licence.recordedBy})` : 'NOT RECORDED — Argos models publish no licence; record it before use' },
      OLLAMA: { enabled: s.engines.OLLAMA.enabled, reachable: Boolean(ol?.ok), model: s.engines.OLLAMA.model, installed: ((ol?.body as { models?: { name: string }[] } | null)?.models ?? []).map((m) => m.name), licence: /^qwen2\.5:7b/.test(s.engines.OLLAMA.model) ? 'Apache-2.0 (Qwen2.5-7B, verified)' : 'Check the licence of this model before use' },
    };
  }

  // ── Languages ──
  languages() {
    return this.prisma.siteLanguage.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
  }
  async addLanguage(dto: { code: string; name: string; nativeName: string; script: string; direction: 'ltr' | 'rtl'; indicCode?: string | null; group?: 'indian' | 'international' }, u: AuthenticatedUser) {
    if (await this.prisma.siteLanguage.findUnique({ where: { code: dto.code } })) throw new ConflictException({ message: 'That language already exists', code: 'EXISTS' });
    const l = await this.prisma.siteLanguage.create({ data: { code: dto.code, name: dto.name, nativeName: dto.nativeName, script: dto.script, direction: dto.direction, indicCode: dto.indicCode ?? null, group: dto.group ?? 'international', websiteEnabled: false, sortOrder: 200 } });
    await this.audit.log({ action: 'language.add', actorId: u.id, entityType: 'SiteLanguage', entityId: l.code });
    return l;
  }
  /** Turning a language on for the website needs at least one verified, enabled pair into it. */
  async updateLanguage(code: string, dto: { websiteEnabled?: boolean; sortOrder?: number }, u: AuthenticatedUser) {
    const l = await this.prisma.siteLanguage.findUnique({ where: { code } });
    if (!l) throw new NotFoundException();
    if (NATIVE.includes(code) && dto.websiteEnabled === false) throw new BadRequestException({ message: 'English and Hindi are the newsroom’s own languages and stay on.', code: 'NATIVE_LANGUAGE' });
    if (dto.websiteEnabled && !NATIVE.includes(code) && !(await this.prisma.translationPair.count({ where: { target: code, enabled: true, verified: true } })))
      throw new ConflictException({ message: `${l.name} cannot be switched on yet: test and verify at least one translation pair into ${l.name} first. Unsupported languages are never advertised.`, code: 'NO_VERIFIED_PAIR' });
    const r = await this.prisma.siteLanguage.update({ where: { code }, data: Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) });
    publicCache.bump();
    await this.audit.log({ action: 'language.update', actorId: u.id, entityType: 'SiteLanguage', entityId: code, metadata: dto });
    return r;
  }

  /**
   * Automatic mode, one click: makes sure English → this language
   * exists on the best engine, tests it with a sample, and switches the language on. The automatic
   * sweep then translates the interface, section names and stories and publishes them, labelled
   * as machine-translated and not reviewed.
   */
  async switchOn(code: string, u: AuthenticatedUser) {
    const l = await this.prisma.siteLanguage.findUnique({ where: { code } });
    if (!l) throw new NotFoundException();
    if (NATIVE.includes(code)) return { language: l, pairs: [] };
    const s = await this.settings();
    if (!s.auto.enabled) throw new ConflictException({ message: 'Automatic mode is off. Test and verify a pair, then switch the language on (or turn automatic mode on).', code: 'AUTO_OFF' });
    const tgt = await languageDef(this.prisma, code);
    const results: { source: string; ok: boolean; sample?: string; error?: string }[] = [];
    // English source only: Hindi → other languages needs a second model (add it separately if needed).
    for (const source of ['en']) {
      const src = await languageDef(this.prisma, source);
      const engine = (ENGINES.find((e) => s.engines[e].enabled && engineSupports(e, src!, tgt!, [])) ?? null) as TranslationEngine | null;
      if (!engine) continue;
      let pair = await this.prisma.translationPair.findUnique({ where: { source_target: { source, target: code } } });
      if (!pair) pair = await this.prisma.translationPair.create({ data: { source, target: code, engine } });
      const tested = await this.testPair(pair.id, undefined, u);
      if (tested.lastTestOk) {
        await this.prisma.translationPair.update({ where: { id: pair.id }, data: { verified: true, enabled: true, verifiedById: u.id, verifiedAt: new Date(), notes: 'Switched on in automatic mode (machine translations published unreviewed, labelled on the website).' } });
        results.push({ source, ok: true, sample: tested.sampleOutput ?? undefined });
      } else results.push({ source, ok: false, error: tested.testError ?? 'Test failed' });
    }
    if (!results.some((r) => r.ok && r.source === 'en'))
      throw new ConflictException({ message: `${l.name} could not be switched on: ${results.find((r) => r.source === 'en')?.error ?? 'no translation engine that supports it is switched on (Languages & translation → IndicTrans2).'}`, code: 'ENGINE_UNAVAILABLE', results });
    const lang = await this.prisma.siteLanguage.update({ where: { code }, data: { websiteEnabled: true } });
    publicCache.bump();
    await autoTranslateSweep(this.prisma, { force: true }); // menus, section names and newest stories queued now
    await this.audit.log({ action: 'language.switch_on', actorId: u.id, entityType: 'SiteLanguage', entityId: code, metadata: { results: results.map((r) => ({ source: r.source, ok: r.ok })) } });
    return { language: lang, pairs: results };
  }

  // ── Pairs ──
  pairs() {
    return this.prisma.translationPair.findMany({ orderBy: [{ source: 'asc' }, { target: 'asc' }] });
  }
  async createPair(dto: { source: string; target: string; engine: TranslationEngine }, u: AuthenticatedUser) {
    const [s, t] = [await languageDef(this.prisma, dto.source), await languageDef(this.prisma, dto.target)];
    if (!s || !t) throw new BadRequestException({ message: 'Unknown language', code: 'UNKNOWN_LANGUAGE' });
    const libre = dto.engine === 'LIBRETRANSLATE' ? (await this.engineStatus()).LIBRETRANSLATE.languages : [];
    if (!engineSupports(dto.engine, s, t, libre))
      throw new BadRequestException({ message: `${dto.engine} does not support ${s.name} → ${t.name}${dto.engine === 'LIBRETRANSLATE' && !libre.length ? ' (the LibreTranslate server is off or unreachable, so its languages are unknown)' : ''}.`, code: 'PAIR_UNSUPPORTED' });
    if (await this.prisma.translationPair.findUnique({ where: { source_target: { source: dto.source, target: dto.target } } })) throw new ConflictException({ message: 'That pair already exists', code: 'EXISTS' });
    const p = await this.prisma.translationPair.create({ data: { source: dto.source, target: dto.target, engine: dto.engine } });
    await this.audit.log({ action: 'translation.pair.create', actorId: u.id, entityType: 'TranslationPair', entityId: p.id, metadata: dto });
    return p;
  }
  /** Translates a sample with the pair's engine and records the result (no content is touched). */
  async testPair(id: string, text: string | undefined, u: AuthenticatedUser) {
    const p = await this.prisma.translationPair.findUnique({ where: { id } });
    if (!p) throw new NotFoundException();
    const sample = (text?.trim() || SAMPLE[p.source] || SAMPLE['en']!).slice(0, 2000);
    try {
      const [s, t] = [await languageDef(this.prisma, p.source), await languageDef(this.prisma, p.target)];
      const r = await translateFields(await engineConfig(this.prisma, p.engine as TranslationEngine), { sample }, s!, t!, []);
      const out = String(r.fields['sample'] ?? '');
      const upd = await this.prisma.translationPair.update({ where: { id }, data: { lastTestAt: new Date(), lastTestOk: true, sampleSource: sample, sampleOutput: out, testError: null, verified: false, enabled: false } });
      await this.audit.log({ action: 'translation.pair.test', actorId: u.id, entityType: 'TranslationPair', entityId: id, metadata: { ok: true } });
      return { ...upd, warnings: r.warnings };
    } catch (e) {
      const upd = await this.prisma.translationPair.update({ where: { id }, data: { lastTestAt: new Date(), lastTestOk: false, testError: (e as Error).message.slice(0, 500), verified: false, enabled: false } });
      return { ...upd, warnings: [] as string[] };
    }
  }
  /** A person who can read the target language confirms the test output is correct; only then can the pair be used. */
  async verifyPair(id: string, dto: { notes?: string }, u: AuthenticatedUser) {
    const p = await this.prisma.translationPair.findUnique({ where: { id } });
    if (!p) throw new NotFoundException();
    if (!p.lastTestOk || !p.sampleOutput) throw new ConflictException({ message: 'Run a successful test translation first, then check its output.', code: 'NOT_TESTED' });
    await engineConfig(this.prisma, p.engine as TranslationEngine).catch((e: Error) => {
      throw new ConflictException({ message: e.message, code: 'ENGINE_UNAVAILABLE' });
    });
    const upd = await this.prisma.translationPair.update({ where: { id }, data: { verified: true, enabled: true, verifiedById: u.id, verifiedAt: new Date(), notes: dto.notes ?? p.notes } });
    await this.audit.log({ action: 'translation.pair.verify', actorId: u.id, entityType: 'TranslationPair', entityId: id, metadata: { engine: p.engine, source: p.source, target: p.target } });
    return upd;
  }
  async setPairEnabled(id: string, enabled: boolean, u: AuthenticatedUser) {
    const p = await this.prisma.translationPair.findUnique({ where: { id } });
    if (!p) throw new NotFoundException();
    if (enabled && !p.verified) throw new ConflictException({ message: 'Test and verify the pair before using it.', code: 'NOT_VERIFIED' });
    const upd = await this.prisma.translationPair.update({ where: { id }, data: { enabled } });
    await this.audit.log({ action: enabled ? 'translation.pair.enable' : 'translation.pair.disable', actorId: u.id, entityType: 'TranslationPair', entityId: id });
    return upd;
  }
  async deletePair(id: string, u: AuthenticatedUser) {
    await this.prisma.translationPair.delete({ where: { id } }).catch(() => {
      throw new NotFoundException();
    });
    await this.audit.log({ action: 'translation.pair.delete', actorId: u.id, entityType: 'TranslationPair', entityId: id });
  }

  // ── Glossary ──
  glossary() {
    return this.prisma.glossaryTerm.findMany({ orderBy: { term: 'asc' } });
  }
  async upsertTerm(id: string | null, dto: { term?: string; doNotTranslate?: boolean; translations?: Record<string, string>; note?: string | null }, u: AuthenticatedUser) {
    const data = Object.fromEntries(Object.entries({ term: dto.term?.trim(), doNotTranslate: dto.doNotTranslate, translations: dto.translations, note: dto.note }).filter(([, v]) => v !== undefined));
    const r = id
      ? await this.prisma.glossaryTerm.update({ where: { id }, data }).catch(() => {
          throw new NotFoundException();
        })
      : await this.prisma.glossaryTerm.create({ data: { term: dto.term!.trim(), doNotTranslate: dto.doNotTranslate ?? false, translations: dto.translations ?? {}, note: dto.note ?? null, createdById: u.id } }).catch(() => {
          throw new ConflictException({ message: 'That term is already in the glossary', code: 'EXISTS' });
        });
    await this.audit.log({ action: id ? 'glossary.update' : 'glossary.create', actorId: u.id, entityType: 'GlossaryTerm', entityId: r.id });
    return r;
  }
  async deleteTerm(id: string, u: AuthenticatedUser) {
    await this.prisma.glossaryTerm.delete({ where: { id } }).catch(() => {
      throw new NotFoundException();
    });
    await this.audit.log({ action: 'glossary.delete', actorId: u.id, entityType: 'GlossaryTerm', entityId: id });
  }

  // ── Requests ──
  /**
   * Queues translations of items into languages. Items: explicit ids, or a whole category's
   * published stories. Only enabled, verified pairs are used; an already published translation
   * stays live — the new machine draft waits for review.
   */
  async request(dto: { subjectType: SubjectType; ids?: string[]; categoryId?: string; targets: string[]; force?: boolean }, u: AuthenticatedUser) {
    if (!SUBJECT_TYPES.includes(dto.subjectType)) throw new BadRequestException({ message: 'Unknown content type', code: 'BAD_TYPE' });
    let ids = dto.ids ?? [];
    if (dto.subjectType === 'ARTICLE' && dto.categoryId) ids = (await this.prisma.article.findMany({ where: { categoryId: dto.categoryId, status: 'PUBLISHED' }, select: { id: true }, orderBy: { publishedAt: 'desc' }, take: 500 })).map((a) => a.id);
    if (dto.subjectType === 'UI') ids = ['ui'];
    if (!ids.length) throw new BadRequestException({ message: 'Choose what to translate', code: 'NOTHING_SELECTED' });
    if (ids.length > 500) throw new BadRequestException({ message: 'Up to 500 items per request', code: 'TOO_MANY' });
    const job = await this.prisma.translationJob.create({ data: { kind: dto.subjectType, description: dto.categoryId ? `Category ${dto.categoryId}` : `${ids.length} item(s)`, targets: dto.targets, requestedById: u.id } });
    const queued: { id: string; target: string }[] = [];
    const skipped: { id: string; target: string; reason: string }[] = [];
    for (const id of ids) {
      const src = await translationSource(this.prisma, dto.subjectType, id);
      if (!src) {
        skipped.push({ id, target: '*', reason: 'not found' });
        continue;
      }
      for (const target of dto.targets) {
        if (target === src.sourceLang) {
          skipped.push({ id, target, reason: 'already in this language' });
          continue;
        }
        if (NATIVE.includes(target) && dto.subjectType !== 'ARTICLE') {
          skipped.push({ id, target, reason: 'English/Hindi versions of this content are made by the newsroom directly' });
          continue;
        }
        const pair = await this.prisma.translationPair.findUnique({ where: { source_target: { source: src.sourceLang, target } } });
        if (!pair?.enabled || !pair.verified) {
          skipped.push({ id, target, reason: `pair ${src.sourceLang} → ${target} not enabled` });
          continue;
        }
        const cur = await this.prisma.contentTranslation.findUnique({ where: { subjectType_subjectId_targetLang: { subjectType: dto.subjectType, subjectId: id, targetLang: target } } });
        if (cur && ['QUEUED', 'TRANSLATING'].includes(cur.status)) {
          skipped.push({ id, target, reason: 'already in progress' });
          continue;
        }
        if (cur && !dto.force && cur.sourceHash === src.hash && ['NEEDS_REVIEW', 'APPROVED', 'PUBLISHED'].includes(cur.status)) {
          skipped.push({ id, target, reason: 'up to date' });
          continue;
        }
        if (cur) await this.prisma.contentTranslation.update({ where: { id: cur.id }, data: { status: 'QUEUED', attempts: 0, error: null, jobId: job.id, requestedById: u.id } });
        else await this.prisma.contentTranslation.create({ data: { subjectType: dto.subjectType, subjectId: id, sourceLang: src.sourceLang, targetLang: target, status: 'QUEUED', jobId: job.id, requestedById: u.id, slug: src.slug, sectionSlug: src.sectionSlug } });
        queued.push({ id, target });
      }
    }
    await this.prisma.translationJob.update({ where: { id: job.id }, data: { total: queued.length } });
    await this.audit.log({ action: 'translation.request', actorId: u.id, entityType: 'TranslationJob', entityId: job.id, metadata: { type: dto.subjectType, queued: queued.length, skipped: skipped.length } });
    return { jobId: job.id, queued: queued.length, skipped };
  }

  private async decorate<T extends { subjectType: string; subjectId: string; sourceHash: string | null; publishedSourceHash: string | null; status: string; publishedFields: unknown }>(t: T) {
    const src = await translationSource(this.prisma, t.subjectType as SubjectType, t.subjectId);
    const draftOutdated = Boolean(src && t.sourceHash && t.sourceHash !== src.hash);
    const liveOutdated = Boolean(src && t.publishedFields && t.publishedSourceHash && t.publishedSourceHash !== src.hash);
    return { ...t, sourceTitle: src?.title ?? '(deleted)', sensitive: src?.sensitive ?? false, sourceLive: src?.live ?? false, outdated: draftOutdated || liveOutdated, displayStatus: liveOutdated || (draftOutdated && t.status !== 'QUEUED' && t.status !== 'TRANSLATING') ? 'OUTDATED' : t.status };
  }
  async list(q: { status?: string; target?: string; type?: string; page?: number }) {
    const where = { ...(q.status && q.status !== 'OUTDATED' ? { status: q.status } : {}), ...(q.target ? { targetLang: q.target } : {}), ...(q.type ? { subjectType: q.type } : {}) };
    const page = Math.max(1, q.page ?? 1);
    const [rows, total, counts] = await Promise.all([
      this.prisma.contentTranslation.findMany({ where, orderBy: { updatedAt: 'desc' }, take: 50, skip: (page - 1) * 50, select: { id: true, subjectType: true, subjectId: true, sourceLang: true, targetLang: true, status: true, version: true, sourceHash: true, publishedSourceHash: true, publishedFields: true, error: true, engine: true, model: true, updatedAt: true, publishedAt: true } }),
      this.prisma.contentTranslation.count({ where }),
      this.prisma.contentTranslation.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    let items = await Promise.all(rows.map((r) => this.decorate(r)));
    if (q.status === 'OUTDATED') items = items.filter((i) => i.outdated);
    return { items: items.map(({ publishedFields: _p, ...i }) => ({ ...i, live: Boolean(_p) })), total, page, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) };
  }
  async get(id: string) {
    const t = await this.prisma.contentTranslation.findUnique({ where: { id }, include: { versions: { orderBy: { version: 'desc' }, select: { id: true, version: true, origin: true, engine: true, model: true, note: true, createdAt: true, createdById: true } } } });
    if (!t) throw new NotFoundException();
    const src = await translationSource(this.prisma, t.subjectType as SubjectType, t.subjectId);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [t.requestedById, t.editedById, t.approvedById, t.publishedById, ...t.versions.map((v) => v.createdById)].filter((x): x is string => Boolean(x)) } }, select: { id: true, displayName: true } })).map((x) => [x.id, x.displayName]));
    const d = await this.decorate(t);
    return { ...d, source: src?.fields ?? null, versions: t.versions.map((v) => ({ ...v, by: v.createdById ? names.get(v.createdById) ?? null : 'Machine' })), people: { requestedBy: names.get(t.requestedById ?? '') ?? null, editedBy: names.get(t.editedById ?? '') ?? null, approvedBy: names.get(t.approvedById ?? '') ?? null, publishedBy: names.get(t.publishedById ?? '') ?? null } };
  }
  async version(id: string, v: number) {
    const r = await this.prisma.translationVersion.findUnique({ where: { translationId_version: { translationId: id, version: v } } });
    if (!r) throw new NotFoundException();
    return r;
  }
  async forSubject(type: string, subjectId: string) {
    const rows = await this.prisma.contentTranslation.findMany({ where: { subjectType: type, subjectId }, select: { id: true, subjectType: true, subjectId: true, targetLang: true, status: true, sourceHash: true, publishedSourceHash: true, publishedFields: true, version: true, error: true } });
    return Promise.all(rows.map(async (r) => {
      const { publishedFields: p, ...d } = await this.decorate(r);
      return { ...d, live: Boolean(p) };
    }));
  }

  /** A human edit: a new version; the translation goes back to review. */
  async edit(id: string, fields: TFields, u: AuthenticatedUser) {
    const t = await this.prisma.contentTranslation.findUnique({ where: { id } });
    if (!t) throw new NotFoundException();
    if (!t.fields || ['QUEUED', 'TRANSLATING'].includes(t.status)) throw new ConflictException({ message: 'Wait for the machine translation to finish first.', code: 'NOT_READY' });
    const cur = t.fields as TFields;
    // Only existing fields can be edited, with the same shape (embeds stay as they were).
    const next: TFields = { ...cur };
    for (const [k, v] of Object.entries(fields)) {
      if (!(k in cur)) continue;
      if (typeof cur[k] === 'string' && typeof v === 'string') next[k] = v.slice(0, 50_000);
      else if (Array.isArray(cur[k]) && Array.isArray(v) && v.length === (cur[k] as unknown[]).length)
        next[k] = (cur[k] as (string | Para)[]).map((old, i) => (typeof old === 'string' ? String((v as unknown[])[i] ?? '') : old.kind === 'embed' ? old : { ...old, text: String(((v as unknown[])[i] as Para)?.text ?? (v as unknown[])[i] ?? '') })) as TFields[string];
    }
    const version = t.version + 1;
    await this.prisma.$transaction([
      this.prisma.translationVersion.create({ data: { translationId: id, version, fields: next as object, origin: 'HUMAN', createdById: u.id, sourceHash: t.sourceHash } }),
      this.prisma.contentTranslation.update({ where: { id }, data: { fields: next as object, version, status: 'NEEDS_REVIEW', editedById: u.id, approvedById: null, approvedAt: null } }),
    ]);
    await this.audit.log({ action: 'translation.edit', actorId: u.id, entityType: 'ContentTranslation', entityId: id, metadata: { version } });
    return this.get(id);
  }
  /** "I have read and checked it" without changes. */
  async markReviewed(id: string, u: AuthenticatedUser) {
    const t = await this.prisma.contentTranslation.findUnique({ where: { id } });
    if (!t?.fields) throw new NotFoundException();
    if (t.status !== 'NEEDS_REVIEW') throw new ConflictException({ message: 'Only a translation waiting for review can be marked as reviewed.', code: 'BAD_STATUS' });
    await this.prisma.contentTranslation.update({ where: { id }, data: { editedById: u.id } });
    await this.audit.log({ action: 'translation.reviewed', actorId: u.id, entityType: 'ContentTranslation', entityId: id });
    return this.get(id);
  }
  async approve(id: string, u: AuthenticatedUser) {
    const t = await this.prisma.contentTranslation.findUnique({ where: { id } });
    if (!t) throw new NotFoundException();
    if (t.status !== 'NEEDS_REVIEW') throw new ConflictException({ message: 'Only a translation waiting for review can be approved.', code: 'BAD_STATUS' });
    const src = await translationSource(this.prisma, t.subjectType as SubjectType, t.subjectId);
    if (src && t.sourceHash !== src.hash) throw new ConflictException({ message: 'The original changed after this draft was made. Translate it again before approving.', code: 'OUTDATED' });
    const s = await this.settings();
    if (src?.sensitive && s.review.secondPersonForSensitive) {
      if (!t.editedById) throw new ForbiddenException({ message: 'Sensitive content (legal, political, investigative or breaking): an editor must review the translation first.', code: 'REVIEW_REQUIRED' });
      if (t.editedById === u.id) throw new ForbiddenException({ message: 'Sensitive content needs a second person: the approver cannot be the person who reviewed or edited it.', code: 'SECOND_PERSON_REQUIRED' });
    }
    await this.prisma.contentTranslation.update({ where: { id }, data: { status: 'APPROVED', approvedById: u.id, approvedAt: new Date() } });
    await this.audit.log({ action: 'translation.approve', actorId: u.id, entityType: 'ContentTranslation', entityId: id, metadata: { sensitive: src?.sensitive ?? false } });
    return this.get(id);
  }
  /** Puts an approved translation on the website (English/Hindi targets become an article draft instead). */
  async publish(id: string, u: AuthenticatedUser) {
    const t = await this.prisma.contentTranslation.findUnique({ where: { id } });
    if (!t) throw new NotFoundException();
    if (t.status !== 'APPROVED') throw new ConflictException({ message: 'Approve the translation first.', code: 'NOT_APPROVED' });
    if (NATIVE.includes(t.targetLang)) throw new BadRequestException({ message: 'English and Hindi versions become newsroom articles: use “Create article draft”.', code: 'USE_ARTICLE' });
    await this.prisma.contentTranslation.update({ where: { id }, data: { status: 'PUBLISHED', publishedFields: t.fields ?? undefined, publishedVersion: t.version, publishedSourceHash: t.sourceHash, publishedById: u.id, publishedAt: new Date() } });
    publicCache.bump();
    await this.audit.log({ action: 'translation.publish', actorId: u.id, entityType: 'ContentTranslation', entityId: id, metadata: { version: t.version, target: t.targetLang } });
    return this.get(id);
  }
  async unpublish(id: string, u: AuthenticatedUser) {
    const t = await this.prisma.contentTranslation.findUnique({ where: { id } });
    if (!t?.publishedFields) throw new ConflictException({ message: 'Not published', code: 'BAD_STATUS' });
    await this.prisma.contentTranslation.update({ where: { id }, data: { publishedFields: Prisma.DbNull, publishedVersion: null, publishedSourceHash: null, publishedAt: null, status: t.status === 'PUBLISHED' ? 'APPROVED' : t.status } });
    publicCache.bump();
    await this.audit.log({ action: 'translation.unpublish', actorId: u.id, entityType: 'ContentTranslation', entityId: id });
    return this.get(id);
  }
  async retry(id: string, u: AuthenticatedUser) {
    const t = await this.prisma.contentTranslation.findUnique({ where: { id } });
    if (!t) throw new NotFoundException();
    if (['QUEUED', 'TRANSLATING'].includes(t.status)) throw new ConflictException({ message: 'Already in progress', code: 'BAD_STATUS' });
    await this.prisma.contentTranslation.update({ where: { id }, data: { status: 'QUEUED', attempts: 0, error: null, requestedById: u.id } });
    await this.audit.log({ action: 'translation.retry', actorId: u.id, entityType: 'ContentTranslation', entityId: id });
    return { id, status: 'QUEUED' };
  }
  /** English ↔ Hindi: an approved translation becomes a linked article DRAFT that goes through the normal editorial workflow. */
  async createArticle(id: string, u: AuthenticatedUser) {
    const t = await this.prisma.contentTranslation.findUnique({ where: { id } });
    if (!t || t.subjectType !== 'ARTICLE' || !NATIVE.includes(t.targetLang)) throw new BadRequestException({ message: 'Only English/Hindi translations of stories become articles', code: 'BAD_TYPE' });
    if (t.status !== 'APPROVED') throw new ConflictException({ message: 'Approve the translation first.', code: 'NOT_APPROVED' });
    const src = await this.prisma.article.findUnique({ where: { id: t.subjectId } });
    if (!src) throw new NotFoundException();
    const f = t.fields as TFields;
    const s = (k: string) => (typeof f[k] === 'string' ? (f[k] as string) : null);
    const paras = (f['body'] as Para[] | undefined) ?? [];
    const body = { type: 'doc', content: paras.map((p) => (p.kind === 'embed' ? p.node : p.kind === 'h' ? { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: p.text }] } : { type: 'paragraph', content: [{ type: 'text', text: p.text }] })) };
    const created = (await this.articles.create({ language: t.targetLang as 'en' | 'hi', headline: s('headline') ?? src.headline, categoryId: src.categoryId, counterpartOf: src.id } as never, u)) as { id: string; version: number };
    await this.articles.update(created.id, { expectedVersion: created.version, subheadline: s('subheadline'), summary: s('summary'), seoTitle: s('seoTitle'), seoDescription: s('seoDescription'), body, editorialNotes: `Machine-assisted translation (${t.engine ?? 'engine'} · ${t.model ?? ''}) from the ${src.language === 'en' ? 'English' : 'Hindi'} story, reviewed in Translations (version ${t.version}). Check before submitting.` } as never, u);
    await this.prisma.contentTranslation.update({ where: { id }, data: { status: 'PUBLISHED', publishedFields: t.fields ?? undefined, publishedVersion: t.version, publishedSourceHash: t.sourceHash, publishedById: u.id, publishedAt: new Date() } });
    await this.audit.log({ action: 'translation.article_created', actorId: u.id, entityType: 'ContentTranslation', entityId: id, metadata: { articleId: created.id } });
    return { articleId: created.id };
  }
  async overview() {
    const [byStatus, byLang, failed, jobs] = await Promise.all([
      this.prisma.contentTranslation.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.contentTranslation.groupBy({ by: ['targetLang', 'status'], _count: { _all: true } }),
      this.prisma.contentTranslation.findMany({ where: { status: 'FAILED' }, orderBy: { updatedAt: 'desc' }, take: 20, select: { id: true, subjectType: true, subjectId: true, targetLang: true, error: true, updatedAt: true } }),
      this.prisma.translationJob.findMany({ orderBy: { createdAt: 'desc' }, take: 15 }),
    ]);
    return { byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])), byLanguage: byLang.map((r) => ({ lang: r.targetLang, status: r.status, count: r._count._all })), failed, jobs };
  }

  // ── Subtitles ──
  subtitles(videoId: string) {
    return this.prisma.subtitleTrack.findMany({ where: { videoId }, orderBy: { language: 'asc' } });
  }
  private async video(videoId: string) {
    const v = await this.prisma.video.findUnique({ where: { id: videoId } });
    if (!v) throw new NotFoundException();
    return v;
  }
  private async label(code: string) {
    const l = await this.prisma.siteLanguage.findUnique({ where: { code } });
    if (!l) throw new BadRequestException({ message: 'Unknown language', code: 'UNKNOWN_LANGUAGE' });
    return l.nativeName === l.name ? l.name : `${l.nativeName} (${l.name})`;
  }
  private async putTrack(videoId: string, language: string, data: { cues: Cue[]; source: string; label?: string; translatedFromId?: string | null; status: string }, u: AuthenticatedUser) {
    const label = data.label ?? (await this.label(language));
    const existing = await this.prisma.subtitleTrack.findUnique({ where: { videoId_language: { videoId, language } } });
    const row = { label, source: data.source, cues: data.cues as object, status: data.status, translatedFromId: data.translatedFromId ?? null, approvedById: null, approvedAt: null };
    return existing ? this.prisma.subtitleTrack.update({ where: { id: existing.id }, data: row }) : this.prisma.subtitleTrack.create({ data: { videoId, language, createdById: u.id, ...row } });
  }
  async uploadSubtitles(videoId: string, dto: { language: string; text: string; label?: string }, u: AuthenticatedUser) {
    await this.video(videoId);
    let cues: Cue[];
    try {
      cues = parseSubtitles(dto.text);
    } catch (e) {
      throw new BadRequestException({ message: (e as Error).message, code: 'BAD_SUBTITLES' });
    }
    const t = await this.putTrack(videoId, dto.language, { cues, source: 'UPLOAD', label: dto.label, status: 'NEEDS_REVIEW' }, u);
    await this.audit.log({ action: 'subtitles.upload', actorId: u.id, entityType: 'Video', entityId: videoId, metadata: { language: dto.language, cues: cues.length } });
    return t;
  }
  /** Builds a subtitle track from the video's APPROVED transcript (timed segments). */
  async subtitlesFromTranscript(videoId: string, u: AuthenticatedUser) {
    const v = await this.video(videoId);
    const tr = await this.prisma.transcript.findUnique({ where: { subjectType_subjectId: { subjectType: 'VIDEO', subjectId: videoId } } });
    if (!tr || tr.status !== 'APPROVED' || !Array.isArray(tr.segments)) throw new ConflictException({ message: 'The video needs an approved transcript (with timings) first.', code: 'NO_TRANSCRIPT' });
    const cues = (tr.segments as unknown as Cue[]).filter((c) => c.text?.trim());
    if (tr.edited) throw new ConflictException({ message: 'The transcript was corrected by hand, so its timings may no longer match the words. Upload an SRT/VTT file instead, or transcribe again.', code: 'TRANSCRIPT_EDITED' });
    const t = await this.putTrack(videoId, tr.language, { cues, source: 'TRANSCRIPT', status: 'NEEDS_REVIEW' }, u);
    await this.audit.log({ action: 'subtitles.from_transcript', actorId: u.id, entityType: 'Video', entityId: v.id, metadata: { cues: cues.length } });
    return t;
  }
  async translateSubtitles(videoId: string, trackId: string, targets: string[], u: AuthenticatedUser) {
    const from = await this.prisma.subtitleTrack.findFirst({ where: { id: trackId, videoId } });
    if (!from) throw new NotFoundException();
    const out: { language: string; status: string; reason?: string }[] = [];
    for (const target of targets) {
      const pair = await this.prisma.translationPair.findUnique({ where: { source_target: { source: from.language, target } } });
      if (!pair?.enabled || !pair.verified) {
        out.push({ language: target, status: 'SKIPPED', reason: `pair ${from.language} → ${target} not enabled` });
        continue;
      }
      await this.putTrack(videoId, target, { cues: from.cues as unknown as Cue[], source: 'TRANSLATION', translatedFromId: from.id, status: 'TRANSLATING' }, u);
      out.push({ language: target, status: 'TRANSLATING' });
    }
    await this.audit.log({ action: 'subtitles.translate', actorId: u.id, entityType: 'Video', entityId: videoId, metadata: { from: from.language, targets } });
    return out;
  }
  async editSubtitles(videoId: string, trackId: string, dto: { cues?: Cue[]; label?: string }, u: AuthenticatedUser) {
    const t = await this.prisma.subtitleTrack.findFirst({ where: { id: trackId, videoId } });
    if (!t) throw new NotFoundException();
    if (dto.cues) for (const c of dto.cues) if (!(c.end > c.start) || typeof c.text !== 'string') throw new BadRequestException({ message: 'Every cue needs a start before its end, and text.', code: 'BAD_CUE' });
    const r = await this.prisma.subtitleTrack.update({ where: { id: trackId }, data: { ...(dto.cues ? { cues: dto.cues.map((c) => ({ start: c.start, end: c.end, text: c.text.slice(0, 500) })) as object } : {}), ...(dto.label ? { label: dto.label } : {}), status: 'NEEDS_REVIEW', approvedById: null, approvedAt: null } });
    await this.audit.log({ action: 'subtitles.edit', actorId: u.id, entityType: 'SubtitleTrack', entityId: trackId });
    return r;
  }
  async approveSubtitles(videoId: string, trackId: string, u: AuthenticatedUser) {
    const t = await this.prisma.subtitleTrack.findFirst({ where: { id: trackId, videoId } });
    if (!t) throw new NotFoundException();
    if (t.status !== 'NEEDS_REVIEW') throw new ConflictException({ message: 'Only a track waiting for review can be approved.', code: 'BAD_STATUS' });
    const r = await this.prisma.subtitleTrack.update({ where: { id: trackId }, data: { status: 'APPROVED', approvedById: u.id, approvedAt: new Date() } });
    publicCache.bump();
    await this.audit.log({ action: 'subtitles.approve', actorId: u.id, entityType: 'SubtitleTrack', entityId: trackId });
    return r;
  }
  async deleteSubtitles(videoId: string, trackId: string, u: AuthenticatedUser) {
    const r = await this.prisma.subtitleTrack.deleteMany({ where: { id: trackId, videoId } });
    if (!r.count) throw new NotFoundException();
    publicCache.bump();
    await this.audit.log({ action: 'subtitles.delete', actorId: u.id, entityType: 'SubtitleTrack', entityId: trackId });
  }
}
