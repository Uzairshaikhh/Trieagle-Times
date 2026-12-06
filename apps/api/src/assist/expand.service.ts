import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { checkExpansion } from '@trieagle/shared';
import type { Prisma } from '@trieagle/database';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ArticlesService } from '../articles/articles.service.js';
import { AssistService } from './assist.service.js';

/** Stages in which a story may still be expanded (before approval; approval then covers the new text). */
const EXPANDABLE = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED_FOR_REVISION'];
const KINDS = ['PRESS_RELEASE', 'DOCUMENT', 'OFFICIAL_RECORD', 'INTERVIEW_NOTES', 'REPORTER_NOTES', 'OTHER'] as const;

export interface AiExpansion {
  status: 'PENDING_APPROVAL' | 'APPROVED';
  paragraphs: string[];
  model: string;
  sourceIds: string[];
  byId: string;
  at: string;
  approvedById?: string;
  approvedAt?: string;
}

const plain = (body: unknown): string => {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return;
    const o = n as { type?: string; text?: string; content?: unknown[] };
    if (typeof o.text === 'string') out.push(o.text);
    o.content?.forEach(walk);
    if (o.type === 'paragraph' || o.type === 'heading') out.push('\n');
  };
  walk(body);
  return out.join('').replace(/\n+/g, '\n').trim();
};

/**
 * AI-assisted expansion of short stories — VERIFIED SOURCES ONLY.
 *  1. Reporters attach source material (press release, document, interview notes); a second person
 *     verifies it (the Super Admin may verify their own).
 *  2. The local, free model (Ollama on our own server) proposes extra paragraphs from the story and
 *     the verified material only.
 *  3. A mechanical fact check removes every sentence with a number, date, name or quotation that is
 *     not in that material (and speculation made of new words).
 *  4. The editor reviews the proposal; adding it saves a new version marked "AI-expanded" — and the
 *     story cannot be published until an editor with approval rights approves the AI paragraphs.
 * With too little verified information nothing is added: the story is laid out as it is.
 */
@Injectable()
export class ExpandService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly articles: ArticlesService,
    private readonly assist: AssistService,
  ) {}

  private isSuper(u: AuthenticatedUser) {
    return u.permissions.has('roles.manage');
  }

  async sources(articleId: string, u: AuthenticatedUser) {
    await this.articles.get(articleId, u); // read access (404 otherwise)
    const rows = await this.prisma.articleSource.findMany({ where: { articleId }, orderBy: { createdAt: 'asc' } });
    const ids = [...new Set(rows.flatMap((r) => [r.addedById, r.verifiedById]).filter((x): x is string => Boolean(x)))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } })).map((x) => [x.id, x.displayName]));
    return rows.map((r) => ({ ...r, addedBy: names.get(r.addedById) ?? null, verifiedBy: r.verifiedById ? (names.get(r.verifiedById) ?? null) : null }));
  }

  async addSource(articleId: string, dto: { title: string; kind: string; content: string; url?: string | null }, u: AuthenticatedUser) {
    await this.articles.get(articleId, u);
    if (!(KINDS as readonly string[]).includes(dto.kind)) throw new BadRequestException({ message: 'Unknown kind of source', code: 'INVALID_KIND' });
    const s = await this.prisma.articleSource.create({ data: { articleId, title: dto.title.trim(), kind: dto.kind, content: dto.content.trim(), url: dto.url?.trim() || null, addedById: u.id } });
    await this.audit.log({ action: 'article.source.add', actorId: u.id, entityType: 'Article', entityId: articleId, metadata: { sourceId: s.id, kind: s.kind } });
    return s;
  }

  async verifySource(articleId: string, sourceId: string, note: string | undefined, u: AuthenticatedUser) {
    const s = await this.prisma.articleSource.findFirst({ where: { id: sourceId, articleId } });
    if (!s) throw new NotFoundException();
    if (s.addedById === u.id && !this.isSuper(u)) throw new ForbiddenException({ message: 'Source material must be verified by a second person, not the one who added it.', code: 'SECOND_PERSON_REQUIRED' });
    const v = await this.prisma.articleSource.update({ where: { id: s.id }, data: { verifiedById: u.id, verifiedAt: new Date(), verificationNote: note?.trim() || null } });
    await this.audit.log({ action: 'article.source.verify', actorId: u.id, entityType: 'Article', entityId: articleId, metadata: { sourceId: s.id } });
    return v;
  }

  async removeSource(articleId: string, sourceId: string, u: AuthenticatedUser) {
    await this.articles.get(articleId, u);
    const s = await this.prisma.articleSource.findFirst({ where: { id: sourceId, articleId } });
    if (!s) throw new NotFoundException();
    await this.prisma.articleSource.delete({ where: { id: s.id } });
    await this.audit.log({ action: 'article.source.remove', actorId: u.id, entityType: 'Article', entityId: articleId, metadata: { sourceId: s.id } });
    return { ok: true };
  }

  private async material(articleId: string) {
    const a = await this.prisma.article.findUnique({ where: { id: articleId }, select: { id: true, language: true, status: true, headline: true, summary: true, body: true, version: true, aiExpansion: true } });
    if (!a) throw new NotFoundException();
    const verified = await this.prisma.articleSource.findMany({ where: { articleId, verifiedAt: { not: null } }, orderBy: { createdAt: 'asc' } });
    const storyText = [a.headline, a.summary ?? '', plain(a.body)].join('\n');
    const corpus = [storyText, ...verified.map((v) => `${v.title}\n${v.content}`)].join('\n\n');
    return { a, verified, storyText, corpus };
  }

  /** Proposal only — nothing is saved. */
  async propose(articleId: string, dto: { targetWords?: number }, u: AuthenticatedUser) {
    await this.articles.get(articleId, u);
    const { a, verified, storyText, corpus } = await this.material(articleId);
    if (!EXPANDABLE.includes(a.status)) throw new ConflictException({ message: 'Only stories that are not yet approved can be expanded (the approval then covers the added text).', code: 'NOT_EXPANDABLE' });
    if (!verified.length) throw new ConflictException({ message: 'Add source material and have a second person verify it first. The AI may only use verified material.', code: 'NO_VERIFIED_SOURCES' });
    const p = await this.assist.requireAi();
    const lang = a.language as 'en' | 'hi';
    const have = storyText.split(/\s+/).length;
    const add = Math.max(60, Math.min(500, dto.targetWords ?? 200));
    const prompt = [
      lang === 'hi' ? 'Write in Hindi (Devanagari script).' : 'Write in English.',
      `You are a careful newspaper sub-editor. Write about ${add} words of ADDITIONAL paragraphs to follow the story below.`,
      'Use ONLY facts stated in the STORY or the VERIFIED SOURCES. Do not add any name, number, date, place, quotation, opinion, prediction or claim that is not in them. Do not speculate. Do not repeat sentences already in the story. If there is nothing more to add from the sources, write nothing.',
      'Output only the new paragraphs, separated by blank lines. No headings, no lists, no notes.',
      '',
      `STORY:\n${storyText.slice(0, 8000)}`,
      '',
      ...verified.map((v, i) => `VERIFIED SOURCE ${i + 1} (${v.kind.replace(/_/g, ' ').toLowerCase()}: ${v.title}):\n${v.content.slice(0, 6000)}`),
    ].join('\n');
    const out = await this.assist.generate(p, p.model, prompt, { options: { temperature: 0.1, num_predict: Math.round(add * 2.2) } }, 300_000);
    const proposed = out
      .split(/\n\s*\n|\n(?=\S)/)
      .map((x) => x.replace(/^[\s\-*•\d.)]+/, '').trim())
      .filter((x) => x.length > 20);
    const checked = checkExpansion(proposed, corpus, storyText, lang);
    await this.audit.log({ action: 'article.ai.expand.propose', actorId: u.id, entityType: 'Article', entityId: articleId, metadata: { model: p.model, proposed: proposed.length, kept: checked.paragraphs.length, removed: checked.removed.length, sources: verified.map((v) => v.id) } });
    return {
      paragraphs: checked.paragraphs,
      removed: checked.removed,
      model: p.model,
      sources: verified.map((v) => ({ id: v.id, title: v.title })),
      originalWords: have,
      addedWords: checked.paragraphs.join(' ').split(/\s+/).filter(Boolean).length,
      message: checked.paragraphs.length ? 'Proposal only: read every paragraph. Adding it saves a new version, and the story cannot be published until an editor approves the AI paragraphs.' : 'There is not enough verified information to expand this story. It will be laid out as it is.',
    };
  }

  /** Adds checked AI paragraphs to the story as a new version, pending editorial approval. */
  async apply(articleId: string, dto: { paragraphs: string[]; expectedVersion: number }, u: AuthenticatedUser) {
    const { a, verified, storyText, corpus } = await this.material(articleId);
    if (!EXPANDABLE.includes(a.status)) throw new ConflictException({ message: 'Only stories that are not yet approved can be expanded.', code: 'NOT_EXPANDABLE' });
    if (!verified.length) throw new ConflictException({ message: 'No verified source material.', code: 'NO_VERIFIED_SOURCES' });
    const paras = dto.paragraphs.map((x) => x.trim()).filter(Boolean);
    if (!paras.length) throw new BadRequestException({ message: 'Nothing to add', code: 'EMPTY' });
    // The same fact check again on what is being saved: nothing unsupported can be slipped in.
    const re = checkExpansion(paras, corpus, storyText, a.language as 'en' | 'hi');
    if (re.removed.length || re.paragraphs.length !== paras.length)
      throw new UnprocessableEntityException({ message: `Some sentences are not supported by the verified sources: ${re.removed.map((r) => `“${r.sentence.slice(0, 80)}” (${r.reason})`).join('; ')}`, code: 'UNSUPPORTED_CONTENT' });
    const body = a.body as { type: string; content?: unknown[] };
    const nextBody = { ...body, content: [...(body.content ?? []), ...paras.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] }))] };
    const prev = (a.aiExpansion as AiExpansion | null) ?? null;
    const saved = await this.articles.update(articleId, { expectedVersion: dto.expectedVersion, body: nextBody } as never, u);
    const policy = await this.assist.policy();
    const exp: AiExpansion = { status: 'PENDING_APPROVAL', paragraphs: [...(prev?.paragraphs ?? []), ...paras], model: policy.model, sourceIds: verified.map((v) => v.id), byId: u.id, at: new Date().toISOString() };
    await this.prisma.article.update({ where: { id: articleId }, data: { aiExpansion: exp as unknown as Prisma.InputJsonValue } });
    await this.audit.log({ action: 'article.ai.expand.apply', actorId: u.id, entityType: 'Article', entityId: articleId, metadata: { paragraphs: paras.length, model: policy.model, version: (saved as { version?: number }).version } });
    return this.articles.get(articleId, u);
  }

  /** An editor with approval rights approves the AI paragraphs (a second person, unless Super Admin). */
  async approve(articleId: string, u: AuthenticatedUser) {
    await this.articles.get(articleId, u);
    const a = await this.prisma.article.findUnique({ where: { id: articleId }, select: { aiExpansion: true } });
    const exp = (a?.aiExpansion as AiExpansion | null) ?? null;
    if (!exp || exp.status !== 'PENDING_APPROVAL') throw new ConflictException({ message: 'No AI paragraphs are waiting for approval.', code: 'NOTHING_PENDING' });
    if (exp.byId === u.id && !this.isSuper(u)) throw new ForbiddenException({ message: 'AI paragraphs must be approved by a second editor, not the person who added them.', code: 'SECOND_PERSON_REQUIRED' });
    const next: AiExpansion = { ...exp, status: 'APPROVED', approvedById: u.id, approvedAt: new Date().toISOString() };
    await this.prisma.article.update({ where: { id: articleId }, data: { aiExpansion: next as unknown as Prisma.InputJsonValue } });
    await this.audit.log({ action: 'article.ai.expand.approve', actorId: u.id, entityType: 'Article', entityId: articleId, metadata: { paragraphs: exp.paragraphs.length } });
    return this.articles.get(articleId, u);
  }
}
