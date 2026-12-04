import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { ComplianceRule, Prisma } from '@trieagle/database';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

export type Outcome = 'PASS' | 'FAIL' | 'REVIEW' | 'NOT_APPLICABLE' | 'NOT_RUN';
export interface RuleResult {
  ruleKey: string;
  ruleVersion: number;
  title: string;
  outcome: Outcome;
  severity: string;
  obligation: string;
  legallyReviewed: boolean;
  message: string;
  location?: string;
  remediation: string;
}

/**
 * Editorial-risk lexicons. They only FLAG passages for a human editor ("REVIEW"); they are
 * never a legal determination and never block publication on their own.
 */
const LEXICON: Record<string, { en: string[]; hi: string[]; hint: string }> = {
  SEXUAL_OFFENCE_VICTIM: { en: ['rape victim', 'rape survivor', 'sexual assault victim', 'molestation victim', 'victim of sexual', 'pocso'], hi: ['बलात्कार पीड़िता', 'दुष्कर्म पीड़िता', 'यौन उत्पीड़न', 'पॉक्सो'], hint: 'Make sure the survivor cannot be identified — no name, address, school, workplace, relatives or photograph.' },
  JUVENILE_IDENTITY: { en: ['minor girl', 'minor boy', 'juvenile', 'child in conflict with law', 'child in conflict with the law', 'year-old boy', 'year-old girl'], hi: ['नाबालिग', 'किशोर', 'बाल अपराधी'], hint: 'Check that the child cannot be identified (name, school, photograph, family details).' },
  COMMUNAL_HATE: { en: ['communal clash', 'communal violence', 'riot', 'lynching', 'hate speech'], hi: ['सांप्रदायिक', 'दंगा', 'दंगे', 'लिंचिंग'], hint: 'Avoid identifying communities in ways that can inflame; attribute claims; prefer verified facts.' },
  DEFAMATION: { en: ['fraudster', 'scamster', 'crook', 'is corrupt', 'is a criminal', 'thief', 'murderer', 'rapist'], hi: ['धोखेबाज़', 'भ्रष्ट', 'अपराधी है', 'चोर', 'हत्यारा'], hint: 'Allegations must be attributed and supported; use “alleged/accused” until a court decides; seek the other side.' },
  SUB_JUDICE: { en: ['accused', 'chargesheet', 'charge sheet', 'undertrial', 'under trial', 'bail plea', 'hearing'], hi: ['आरोपी', 'आरोप पत्र', 'सुनवाई', 'जमानत'], hint: 'Report court proceedings fairly; do not prejudge guilt or comment on pending matters.' },
  PRIVACY: { en: ['home address', 'phone number', 'mobile number', 'aadhaar', 'medical records', 'bank account'], hi: ['घर का पता', 'मोबाइल नंबर', 'आधार', 'मेडिकल रिकॉर्ड', 'बैंक खाता'], hint: 'Publish private details only with a clear public interest.' },
};
const STOP = new Set('a an the and or of to in on at by for with from as is are was were be it this that its his her their said says after over new'.split(' ').concat('का की के है में और से को ने पर यह कि एक भी'.split(' ')));
const toks = (s: string) => (s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((t) => t.length > 2 && !STOP.has(t));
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

/**
 * Compliance engine (Phase 10). Evaluates the seeded rule library against an issue or a
 * story and stores a report. Rule texts and references are PENDING LEGAL REVIEW until the
 * publisher's counsel marks them reviewed; the platform never claims government approval.
 * Mandatory BLOCKER/ERROR failures make a report fail unless the Super Admin records an
 * audited override with a justification.
 */
@Injectable()
export class ComplianceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  rules() {
    return this.prisma.complianceRule.findMany({ orderBy: [{ category: 'asc' }, { ruleKey: 'asc' }], include: { versions: { orderBy: { version: 'desc' }, take: 5, select: { version: true, changeNote: true, createdAt: true } } } });
  }

  async reviewRule(id: string, dto: { status: 'VERIFIED' | 'PENDING_LEGAL_REVIEW'; isActive?: boolean; legalReference?: string; note: string }, u: AuthenticatedUser) {
    const r = await this.prisma.complianceRule.findUnique({ where: { id } });
    if (!r) throw new NotFoundException();
    if (!dto.note?.trim()) throw new BadRequestException({ message: 'Record who reviewed the rule and on what basis', code: 'COMMENT_REQUIRED' });
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.complianceRule.update({ where: { id }, data: { reviewStatus: dto.status, isActive: dto.isActive ?? r.isActive, legalReference: dto.legalReference?.trim() || r.legalReference, version: r.version + 1, lastReviewedAt: new Date(), lastReviewedById: u.id } });
      await tx.complianceRuleVersion.create({ data: { ruleId: id, version: next.version, snapshot: next as unknown as Prisma.InputJsonValue, changeNote: dto.note.trim().slice(0, 1000), changedById: u.id } });
      return next;
    });
    await this.audit.log({ action: 'compliance.rule.review', actorId: u.id, entityType: 'ComplianceRule', entityId: id, metadata: { status: dto.status, note: dto.note } });
    return updated;
  }

  private result(rule: ComplianceRule, outcome: Outcome, message: string, location?: string): RuleResult {
    return { ruleKey: rule.ruleKey, ruleVersion: rule.version, title: rule.title, outcome, severity: rule.severity, obligation: rule.obligation, legallyReviewed: rule.reviewStatus === 'VERIFIED', message, location, remediation: rule.remediation };
  }

  // ── Issue ────────────────────────────────────────────────
  async runIssue(id: string, u: AuthenticatedUser) {
    const n = await this.prisma.newspaper.findUnique({ where: { id }, include: { pages: { orderBy: { pageNumber: 'asc' }, include: { blocks: true } } } });
    if (!n) throw new NotFoundException();
    const profile = await this.prisma.publicationProfile.findUnique({ where: { publicationId: n.publicationId } });
    const preflight = await this.prisma.preflightReport.findFirst({ where: { newspaperId: id }, orderBy: { createdAt: 'desc' } });
    const pre = ((preflight?.results as { items?: { level: string; code: string; message: string; page?: number }[] } | null)?.items ?? []);
    const rules = await this.prisma.complianceRule.findMany({ where: { isActive: true, subject: { in: ['ISSUE', 'PAGE'] }, languages: { has: n.language }, frequencies: { has: n.frequency } } });
    const blocks = n.pages.flatMap((p) => p.blocks.map((b) => ({ ...b, pageNumber: p.pageNumber })));
    const out: RuleResult[] = [];
    for (const rule of rules) {
      const cfg = (rule.validatorConfig ?? {}) as Record<string, unknown>;
      switch (rule.validatorKey) {
        case 'issue.requiredBlockPresent': {
          const c = blocks.filter((b) => b.type === cfg['blockType'] && !b.isHidden).length;
          out.push(this.result(rule, c >= Number(cfg['minCount'] ?? 1) ? 'PASS' : 'FAIL', c ? `${c} visible ${String(cfg['blockType']).toLowerCase()} block(s).` : `No visible ${String(cfg['blockType']).toLowerCase()} block in the issue.`));
          break;
        }
        case 'issue.frontPageBlockPresent': {
          const ok = blocks.some((b) => b.pageNumber === 1 && b.type === cfg['blockType'] && !b.isHidden);
          out.push(this.result(rule, ok ? 'PASS' : 'FAIL', ok ? 'Present on page 1.' : 'Missing on page 1.', 'page 1'));
          break;
        }
        case 'profile.requiredFields': {
          const missing = ((cfg['fields'] as string[]) ?? []).filter((f) => !String((profile as Record<string, unknown> | null)?.[f] ?? '').trim());
          const noWording = !profile?.imprintTemplate?.trim();
          out.push(this.result(rule, missing.length || noWording ? 'FAIL' : 'PASS', missing.length || noWording ? `Missing: ${[...missing, ...(noWording ? ['imprint wording'] : [])].join(', ')}.` : 'All particulars present.', 'Settings → Publication profile'));
          break;
        }
        case 'profile.registrationVerified': {
          const has = Boolean(profile?.registrationNumber || profile?.registrationStatement);
          out.push(this.result(rule, !has ? 'NOT_APPLICABLE' : profile!.registrationVerified ? 'PASS' : 'FAIL', !has ? 'No registration details are printed.' : profile!.registrationVerified ? 'Verified by the publisher against the certificate.' : 'Registration details are printed but not verified by the publisher.'));
          break;
        }
        case 'profile.textAvoidsPatterns': {
          const text = String((profile as Record<string, unknown> | null)?.[String(cfg['field'])] ?? '');
          const hits = ((cfg['patterns'] as string[]) ?? []).filter((p) => new RegExp(p, 'i').test(text));
          out.push(this.result(rule, hits.length ? 'REVIEW' : 'PASS', hits.length ? `The ${String(cfg['field'])} uses wording for counsel to confirm: ${hits.join(', ')}.` : 'No wording to confirm.'));
          break;
        }
        case 'page.protectedBlocksIntact': {
          const bad = blocks.filter((b) => b.isProtected && b.isHidden);
          out.push(this.result(rule, bad.length ? 'FAIL' : 'PASS', bad.length ? `Hidden protected zones: ${bad.map((b) => `${b.name} (p${b.pageNumber})`).join(', ')}.` : 'All protected zones visible.'));
          break;
        }
        case 'page.adZonesLabelled': {
          const ads = blocks.filter((b) => b.type === 'AD_ZONE' && !b.isHidden && b.mediaId);
          const unl = ads.filter((b) => !String(((b.content ?? {}) as { props?: Record<string, unknown> }).props?.['label'] ?? '').trim());
          out.push(this.result(rule, !ads.length ? 'NOT_APPLICABLE' : unl.length ? 'FAIL' : 'PASS', !ads.length ? 'No advertisements placed.' : unl.length ? `Unlabelled advertisements: ${unl.map((b) => `p${b.pageNumber}`).join(', ')}.` : `${ads.length} advertisement(s), all labelled.`));
          break;
        }
        case 'print.bleedPresent': {
          const min = Number(cfg['minBleedMm'] ?? 3);
          const bad = n.pages.filter((p) => p.bleedMm < min);
          out.push(this.result(rule, bad.length ? 'FAIL' : 'PASS', bad.length ? `Bleed below ${min} mm on pages ${bad.map((p) => p.pageNumber).join(', ')}.` : `Bleed ${n.pages[0]?.bleedMm ?? 0} mm on every page.`));
          break;
        }
        case 'print.imageResolution':
        case 'print.noTextOverflow': {
          if (!preflight) {
            out.push(this.result(rule, 'NOT_RUN', 'Run preflight on the issue first (it measures the rendered pages).'));
            break;
          }
          const want = rule.validatorKey === 'print.noTextOverflow' ? /OVERFLOW|FIT/ : /PPI|RESOLUTION/;
          const items = pre.filter((i) => want.test(i.code) && i.level === 'error');
          out.push(this.result(rule, items.length ? 'FAIL' : 'PASS', items.length ? items.slice(0, 5).map((i) => i.message).join(' ') : `Passed in the latest preflight (${preflight.createdAt.toISOString().slice(0, 16).replace('T', ' ')}).`));
          break;
        }
        default:
          out.push(this.result(rule, 'NOT_RUN', `No validator for ${rule.validatorKey} on issues.`));
      }
    }
    // Story-level rules for every story placed in the issue.
    const ids = [...new Set(blocks.map((b) => b.articleId).filter((x): x is string => Boolean(x)))];
    for (const aid of ids) for (const r of await this.articleResults(aid)) if (r.outcome === 'FAIL' || r.outcome === 'REVIEW') out.push({ ...r, location: r.location ?? `story ${aid}` });
    return this.store('ISSUE', id, id, out, u);
  }

  // ── Story ────────────────────────────────────────────────
  private async articleResults(id: string): Promise<RuleResult[]> {
    const a = await this.prisma.article.findUnique({ where: { id }, include: { corrections: true } });
    if (!a) throw new NotFoundException();
    const rules = await this.prisma.complianceRule.findMany({ where: { isActive: true, subject: 'ARTICLE', languages: { has: a.language } } });
    const text = `${a.headline} ${a.subheadline ?? ''} ${a.summary ?? ''} ${plain(a.body)}`;
    const lower = text.toLowerCase();
    const out: RuleResult[] = [];
    for (const rule of rules) {
      const cfg = (rule.validatorConfig ?? {}) as Record<string, unknown>;
      if (rule.validatorKey === 'article.sponsoredLabelled') out.push(this.result(rule, !a.isSponsored ? 'NOT_APPLICABLE' : a.sponsorLabel?.trim() ? 'PASS' : 'FAIL', !a.isSponsored ? 'Not sponsored.' : a.sponsorLabel?.trim() ? `Labelled “${a.sponsorLabel}”.` : 'Sponsored story without a visible sponsor label.', a.headline));
      else if (rule.validatorKey === 'article.correctionVisible') {
        const hidden = a.corrections.filter((c) => c.kind === 'CORRECTION' && !c.isPublic);
        out.push(this.result(rule, !a.corrections.length ? 'NOT_APPLICABLE' : hidden.length ? 'REVIEW' : 'PASS', !a.corrections.length ? 'No corrections.' : hidden.length ? `${hidden.length} correction(s) not shown publicly.` : 'Corrections shown publicly.', a.headline));
      } else if (rule.validatorKey === 'article.riskLexicon') {
        const key = String(cfg['lexicon']);
        if (key === 'MISLEADING_HEADLINE') {
          const head = toks(a.headline);
          const body = new Set(toks(`${a.summary ?? ''} ${plain(a.body)}`));
          const missing = head.filter((t) => !body.has(t));
          const flag = head.length >= 3 && missing.length / head.length > 0.5;
          out.push(this.result(rule, flag ? 'REVIEW' : 'PASS', flag ? `Headline words not found in the story: ${missing.slice(0, 6).join(', ')}. Check the headline is supported.` : 'Headline terms appear in the story.', a.headline));
          continue;
        }
        const lex = LEXICON[key];
        if (!lex) continue;
        const hits = [...new Set(lex[a.language].filter((w) => lower.includes(w.toLowerCase())))];
        out.push(this.result(rule, hits.length ? 'REVIEW' : 'PASS', hits.length ? `Mentions: ${hits.join(', ')}. ${lex.hint}` : 'Nothing flagged.', a.headline));
      }
    }
    return out;
  }

  async runArticle(id: string, u: AuthenticatedUser) {
    return this.store('ARTICLE', id, null, await this.articleResults(id), u);
  }

  private async store(subject: 'ISSUE' | 'ARTICLE', subjectId: string, newspaperId: string | null, results: RuleResult[], u: AuthenticatedUser) {
    const failing = results.filter((r) => r.outcome === 'FAIL' && r.obligation === 'MANDATORY');
    const blockerCount = failing.filter((r) => r.severity === 'BLOCKER').length;
    const errorCount = failing.filter((r) => r.severity === 'ERROR').length;
    const warningCount = results.filter((r) => r.outcome === 'REVIEW' || (r.outcome === 'FAIL' && r.obligation !== 'MANDATORY') || (r.outcome === 'FAIL' && r.severity === 'WARNING')).length;
    const previous = await this.prisma.complianceReport.findFirst({ where: { subject, subjectId }, orderBy: { createdAt: 'desc' }, include: { overrides: { include: { rule: { select: { ruleKey: true } } } } } });
    const rep = await this.prisma.complianceReport.create({ data: { subject, subjectId, newspaperId, passed: blockerCount + errorCount === 0, blockerCount, errorCount, warningCount, results: results as unknown as Prisma.InputJsonValue, ranById: u.id } });
    // An override authorised for this issue/story stays in force on later checks while the rule still fails.
    for (const o of previous?.overrides ?? []) {
      if (!failing.some((f) => f.ruleKey === o.rule.ruleKey)) continue;
      await this.prisma.complianceOverride.create({ data: { reportId: rep.id, ruleId: o.ruleId, justification: o.justification, authorisedById: o.authorisedById } });
      await this.audit.log({ action: 'compliance.override.carried', actorId: u.id, entityType: 'ComplianceReport', entityId: rep.id, metadata: { ruleKey: o.rule.ruleKey, from: previous!.id } });
    }
    await this.audit.log({ action: 'compliance.run', actorId: u.id, entityType: subject === 'ISSUE' ? 'Newspaper' : 'Article', entityId: subjectId, metadata: { report: rep.id, passed: rep.passed, blockerCount, errorCount, warningCount } });
    return this.report(rep.id);
  }

  async report(id: string) {
    const r = await this.prisma.complianceReport.findUnique({ where: { id }, include: { overrides: { include: { rule: { select: { ruleKey: true } } } } } });
    if (!r) throw new NotFoundException();
    const overridden = new Set(r.overrides.map((o) => o.rule.ruleKey));
    const results = (r.results as unknown as RuleResult[]).map((x) => ({ ...x, overridden: overridden.has(x.ruleKey) }));
    const open = results.filter((x) => x.outcome === 'FAIL' && x.obligation === 'MANDATORY' && ['BLOCKER', 'ERROR'].includes(x.severity) && !x.overridden);
    return { ...r, results, passedWithOverrides: open.length === 0, overrides: r.overrides.map((o) => ({ ruleKey: o.rule.ruleKey, justification: o.justification, authorisedById: o.authorisedById, createdAt: o.createdAt })) };
  }

  async reports(q: { subject?: string; subjectId?: string }) {
    return this.prisma.complianceReport.findMany({ where: { ...(q.subject ? { subject: q.subject as never } : {}), ...(q.subjectId ? { subjectId: q.subjectId } : {}) }, orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, subject: true, subjectId: true, passed: true, blockerCount: true, errorCount: true, warningCount: true, createdAt: true } });
  }

  /** Super Admin only (`compliance.override`): justified, audit-logged override of one failed rule. */
  async override(reportId: string, ruleKey: string, justification: string, u: AuthenticatedUser) {
    if (!u.permissions.has('compliance.override')) throw new ForbiddenException({ message: 'Only the Super Admin can override a compliance rule', code: 'FORBIDDEN' });
    if ((justification?.trim().length ?? 0) < 20) throw new BadRequestException({ message: 'Give a justification of at least 20 characters', code: 'COMMENT_REQUIRED' });
    const rep = await this.report(reportId);
    const res = rep.results.find((r) => r.ruleKey === ruleKey);
    if (!res || res.outcome !== 'FAIL') throw new ConflictException({ message: 'Only a failed rule can be overridden', code: 'NOT_FAILED' });
    const rule = await this.prisma.complianceRule.findUnique({ where: { ruleKey } });
    await this.prisma.complianceOverride.create({ data: { reportId, ruleId: rule!.id, justification: justification.trim().slice(0, 2000), authorisedById: u.id } });
    await this.audit.log({ action: 'compliance.override', actorId: u.id, entityType: 'ComplianceReport', entityId: reportId, metadata: { ruleKey, justification } });
    return this.report(reportId);
  }

  // ── Grievances (reader complaints to the Grievance Officer) ──
  async grievances(status?: string) {
    const rows = await this.prisma.grievanceRequest.findMany({ where: status ? { status: status as never } : {}, orderBy: [{ status: 'asc' }, { dueBy: 'asc' }], take: 300, include: { assignedTo: { select: { id: true, displayName: true } } } });
    const now = Date.now();
    return rows.map((g) => ({ ...g, overdue: !!g.dueBy && g.dueBy.getTime() < now && !['RESOLVED', 'REJECTED'].includes(g.status) }));
  }

  async updateGrievance(id: string, dto: { status?: 'ACKNOWLEDGED' | 'IN_PROGRESS' | 'RESOLVED' | 'REJECTED'; response?: string; assignedToId?: string | null }, u: AuthenticatedUser) {
    const g = await this.prisma.grievanceRequest.findUnique({ where: { id } });
    if (!g) throw new NotFoundException();
    if ((dto.status === 'RESOLVED' || dto.status === 'REJECTED') && !(dto.response ?? g.response)?.trim()) throw new BadRequestException({ message: 'Record the decision sent to the complainant', code: 'COMMENT_REQUIRED' });
    const updated = await this.prisma.grievanceRequest.update({
      where: { id },
      data: {
        ...(dto.status ? { status: dto.status } : {}),
        ...(dto.response !== undefined ? { response: dto.response.trim().slice(0, 5000) } : {}),
        ...(dto.assignedToId !== undefined ? { assignedToId: dto.assignedToId } : {}),
        ...(dto.status && dto.status !== 'RESOLVED' && dto.status !== 'REJECTED' && !g.acknowledgedAt ? { acknowledgedAt: new Date() } : {}),
        ...(dto.status === 'RESOLVED' || dto.status === 'REJECTED' ? { respondedAt: new Date(), acknowledgedAt: g.acknowledgedAt ?? new Date() } : {}),
      },
    });
    await this.audit.log({ action: 'grievance.update', actorId: u.id, entityType: 'GrievanceRequest', entityId: id, metadata: { status: dto.status, assigned: dto.assignedToId } });
    if (dto.assignedToId && dto.assignedToId !== u.id) await this.notifications.toUsers([dto.assignedToId], { type: 'grievance', title: `Grievance ${g.ticketNumber} assigned to you`, body: g.subject, link: '/grievances' });
    return updated;
  }
}
