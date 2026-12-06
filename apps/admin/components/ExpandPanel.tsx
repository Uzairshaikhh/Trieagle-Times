'use client';

import { useState } from 'react';
import { Badge, Button, Field } from '@trieagle/ui';
import { Notice, Select, TextArea } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';

interface Source { id: string; title: string; kind: string; content: string; url: string | null; addedById: string; addedBy: string | null; verifiedBy: string | null; verifiedAt: string | null; verificationNote: string | null; createdAt: string }
interface Proposal { paragraphs: string[]; removed: { sentence: string; reason: string }[]; model: string; sources: { id: string; title: string }[]; originalWords: number; addedWords: number; message: string }
export interface AiExpansion { status: 'PENDING_APPROVAL' | 'APPROVED'; paragraphs: string[]; model: string; byId: string; at: string; approvedById?: string; approvedAt?: string }

const KINDS: [string, string][] = [
  ['PRESS_RELEASE', 'Press release'],
  ['DOCUMENT', 'Document'],
  ['OFFICIAL_RECORD', 'Official record'],
  ['INTERVIEW_NOTES', 'Interview notes'],
  ['REPORTER_NOTES', 'Reporter’s notes'],
  ['OTHER', 'Other'],
];
const EXPANDABLE = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED_FOR_REVISION'];

/**
 * Expand a short story with the free local AI — from VERIFIED source material only. Every proposed
 * sentence is fact-checked against the story and its verified sources; anything with a number, name,
 * date or quotation not found there is removed. Adding the proposal saves a new version, and the story
 * cannot be published until an editor approves the AI paragraphs.
 */
export function ExpandPanel({ article, dirty, editable, onChanged }: { article: { id: string; version: number; status: string; language: 'en' | 'hi'; aiExpansion?: AiExpansion | null }; dirty: boolean; editable: boolean; onChanged: (a: never) => void }) {
  const { can, me } = useAuth();
  const { data: sources, reload } = useApi<Source[]>(`/articles/${article.id}/sources`);
  const [adding, setAdding] = useState(false);
  const [words, setWords] = useState(200);
  const [busy, setBusy] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const verified = sources?.filter((s) => s.verifiedAt) ?? [];
  const canVerify = can('articles.review') || can('articles.approve');
  const isSuper = can('roles.manage');
  const exp = article.aiExpansion ?? null;
  const run = async <T,>(label: string, fn: () => Promise<T>, ok?: (r: T) => string) => {
    setBusy(label);
    setMsg(null);
    try {
      const r = await fn();
      if (ok) setMsg({ tone: 'success', text: ok(r) });
      return r;
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
      return null;
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3 text-[13px]" data-testid="expand-panel">
      <p className="text-ink-2">For a story that is too short: the free AI on our own server writes extra paragraphs from <strong>verified source material only</strong>. Sentences with a number, name, date or quotation that is not in that material are removed automatically, and an editor must approve the result before the story can be published.</p>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      {exp?.status === 'PENDING_APPROVAL' && (
        <div className="border-l-[3px] border-warning bg-warning-tint p-2" data-testid="ai-pending">
          <p className="font-semibold">{exp.paragraphs.length} AI-added paragraph{exp.paragraphs.length === 1 ? '' : 's'} waiting for approval ({exp.model}, {fmtDateTime(exp.at)}). The story cannot be published until they are approved.</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5" lang={article.language}>{exp.paragraphs.map((p, i) => <li key={i}>{p}</li>)}</ol>
          {can('articles.approve') && (exp.byId !== me?.id || isSuper) && (
            <Button size="sm" className="mt-2" disabled={Boolean(busy)} onClick={() => void run('approve', () => api(`/articles/${article.id}/expand/approve`, { method: 'POST' }), () => 'AI paragraphs approved.').then((a) => a && onChanged(a as never))}>Approve AI paragraphs</Button>
          )}
          {exp.byId === me?.id && !isSuper && <p className="mt-1 text-ink-2">A second editor must approve them.</p>}
        </div>
      )}
      {exp?.status === 'APPROVED' && <p className="text-success">AI-added paragraphs approved {exp.approvedAt ? fmtDateTime(exp.approvedAt) : ''}.</p>}

      <div>
        <h4 className="mb-1 font-semibold">Source material ({verified.length} verified of {sources?.length ?? 0})</h4>
        <ul className="space-y-1.5">
          {sources?.map((s) => (
            <li key={s.id} className="border border-border p-2" data-testid="source">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold">{s.title}</span>
                <Badge tone="neutral">{KINDS.find((k) => k[0] === s.kind)?.[1] ?? s.kind}</Badge>
                {s.verifiedAt ? <Badge tone="success">Verified by {s.verifiedBy}</Badge> : <Badge tone="warning">Not verified</Badge>}
              </div>
              <p className="mt-1 line-clamp-3 whitespace-pre-line text-ink-2" lang={article.language}>{s.content}</p>
              <div className="mt-1 flex gap-2">
                {!s.verifiedAt && canVerify && (s.addedById !== me?.id || isSuper) && <Button size="sm" variant="secondary" disabled={Boolean(busy)} onClick={() => void run('verify', () => api(`/articles/${article.id}/sources/${s.id}/verify`, { method: 'POST', body: JSON.stringify({}) }), () => 'Source verified.').then(() => reload())}>Verify (I checked it)</Button>}
                {!s.verifiedAt && s.addedById === me?.id && !isSuper && <span className="text-ink-2">A second person must verify it.</span>}
                {editable && <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={() => void run('remove', () => api(`/articles/${article.id}/sources/${s.id}`, { method: 'DELETE' })).then(() => reload())}>Remove</Button>}
              </div>
            </li>
          ))}
        </ul>
        {editable && !adding && <Button size="sm" variant="secondary" className="mt-2" onClick={() => setAdding(true)}>Add source material</Button>}
        {adding && (
          <form
            className="mt-2 grid gap-2 border border-border bg-warm p-2"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void run('add', () => api(`/articles/${article.id}/sources`, { method: 'POST', body: JSON.stringify({ title: f.get('title'), kind: f.get('kind'), content: f.get('content'), url: String(f.get('url') ?? '') || null }) }), () => 'Source added. A second person must verify it before the AI can use it.').then((r) => {
                if (r) {
                  setAdding(false);
                  void reload();
                }
              });
            }}
          >
            <Field label="Title (e.g. Municipal commissioner’s press note, 6 Dec)" name="title" required minLength={3} />
            <Select label="Kind" name="kind" defaultValue="PRESS_RELEASE">{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
            <TextArea label="The material itself (paste the text)" name="content" required minLength={20} rows={6} />
            <Field label="Link (optional)" name="url" type="url" />
            <div className="flex gap-2"><Button size="sm" type="submit" disabled={Boolean(busy)}>Save source</Button><Button size="sm" type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button></div>
          </form>
        )}
      </div>

      {editable && EXPANDABLE.includes(article.status) && (
        <div className="border-t border-border pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">About
              <select className="h-8 border border-border px-1" value={words} onChange={(e) => setWords(Number(e.target.value))} aria-label="Words to add">
                {[100, 200, 300, 400].map((w) => <option key={w} value={w}>{w}</option>)}
              </select>
              more words
            </label>
            <Button size="sm" disabled={Boolean(busy) || !verified.length} onClick={() => void run('propose', () => api<Proposal>(`/articles/${article.id}/expand`, { method: 'POST', body: JSON.stringify({ targetWords: words }) })).then((p) => p && setProposal(p))}>
              {busy === 'propose' ? 'Writing (up to a few minutes)…' : 'Propose expansion'}
            </Button>
          </div>
          {!verified.length && <p className="mt-1 text-ink-2">Needs at least one verified source.</p>}
        </div>
      )}
      {editable && !EXPANDABLE.includes(article.status) && <p className="text-ink-2">Expansion is available before a story is approved (the approval then covers the added text).</p>}

      {proposal && (
        <div className="border border-navy/40 p-2" data-testid="proposal">
          <p className="mb-1">{proposal.message}</p>
          {proposal.paragraphs.length > 0 && (
            <>
              <p className="text-ink-2">+{proposal.addedWords} words to the {proposal.originalWords}-word story · {proposal.model}{/^llama/i.test(proposal.model) ? ' (Built with Llama)' : ''} · from {proposal.sources.map((s) => s.title).join(', ')}</p>
              <ol className="mt-1 list-decimal space-y-1 border-l-[3px] border-navy/40 bg-[#eef3fb] py-1 pl-6 pr-2" lang={article.language}>{proposal.paragraphs.map((p, i) => <li key={i}><Badge tone="navy">AI</Badge> {p}</li>)}</ol>
              <div className="mt-2 flex gap-2">
                <Button size="sm" disabled={Boolean(busy) || dirty} onClick={() => void run('apply', () => api(`/articles/${article.id}/expand/apply`, { method: 'POST', body: JSON.stringify({ paragraphs: proposal.paragraphs, expectedVersion: article.version }) }), () => 'Added as a new version. An editor must approve the AI paragraphs before publishing.').then((a) => { if (a) { setProposal(null); onChanged(a as never); } })}>Add to story (new version)</Button>
                <Button size="sm" variant="ghost" onClick={() => setProposal(null)}>Discard</Button>
              </div>
              {dirty && <p className="mt-1 text-warning">Save your other changes first.</p>}
            </>
          )}
          {proposal.removed.length > 0 && (
            <details className="mt-2 text-ink-2">
              <summary className="cursor-pointer">{proposal.removed.length} sentence{proposal.removed.length === 1 ? '' : 's'} removed by the fact check</summary>
              <ul className="mt-1 space-y-1">{proposal.removed.map((r, i) => <li key={i}>“{r.sentence}” — {r.reason}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
