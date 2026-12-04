'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

interface Check {
  duplicates: { id: string; headline: string; status: string; bodySimilarity: number; headlineSimilarity: number }[];
  tags: { id: string; name: string; hits: number }[];
  categories: { id: string; name: string; sharedWords: number }[];
  method: string;
}
interface Issue { kind: string; message: string; excerpt: string; suggestion?: string }
interface Seo { score: number; checks: { ok: boolean; label: string; advice?: string }[]; suggestions: { seoTitle: string; seoDescription: string; keywords: string[] } }

const plain = (body: unknown): string => {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return;
    const o = n as { text?: string; content?: unknown[]; type?: string };
    if (typeof o.text === 'string') out.push(o.text);
    o.content?.forEach(walk);
    if (o.type === 'paragraph') out.push('\n');
  };
  walk(body);
  return out.join(' ');
};

/**
 * Free editorial assistance: duplicate check, tag and section suggestions (built in, no AI),
 * plus optional headline ideas from a local open-source model when the Super Admin has turned
 * it on. Nothing is applied automatically — every suggestion needs a click.
 */
export function AssistPanel(props: {
  articleId: string;
  language: 'en' | 'hi';
  headline: string;
  body: unknown;
  tagIds: string[];
  categoryId: string;
  editable: boolean;
  summary?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  slug?: string;
  hasImage?: boolean;
  imageAlt?: string | null;
  hasCounterpart?: boolean;
  onAddTag: (t: { id: string; name: string }) => void;
  onSetCategory: (id: string) => void;
  onUseHeadline: (h: string) => void;
  onUseSummary?: (s: string) => void;
  onUseSeoTitle?: (s: string) => void;
  onUseSeoDescription?: (s: string) => void;
}) {
  const { articleId, language, headline, body, tagIds, categoryId, editable, onAddTag, onSetCategory, onUseHeadline } = props;
  const router = useRouter();
  const { data: ai } = useApi<{ enabled: boolean; reachable: boolean; model: string }>('/settings/ai');
  const [res, setRes] = useState<Check | null>(null);
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [sum, setSum] = useState<string | null>(null);
  const [seo, setSeo] = useState<Seo | null>(null);
  const [tr, setTr] = useState<{ headline: string; warnings: string[] } | null>(null);
  const paragraphs = () => plain(body).split(/\s*\n\s*/).map((x) => x.trim()).filter(Boolean);
  const btn = 'w-full border border-border px-3 py-1.5 font-semibold hover:bg-warm disabled:opacity-50';
  async function translateDraft() {
    const t = await api<{ language: 'en' | 'hi'; headline: string; summary: string; paragraphs: string[]; warnings: string[] }>('/assist/translate', { method: 'POST', body: JSON.stringify({ from: language, headline, summary: props.summary ?? null, paragraphs: paragraphs() }) });
    const created = await api<{ id: string; version: number }>('/articles', { method: 'POST', body: JSON.stringify({ language: t.language, headline: t.headline, categoryId, counterpartOf: articleId }) });
    const doc = { type: 'doc', content: t.paragraphs.map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })) };
    await api(`/articles/${created.id}`, { method: 'PATCH', body: JSON.stringify({ expectedVersion: created.version, body: doc, summary: t.summary || null, editorialNotes: `MACHINE TRANSLATION DRAFT (local AI) from the ${language === 'en' ? 'English' : 'Hindi'} story. Check every sentence, name and figure before submitting.${t.warnings.length ? ` Warning: ${t.warnings.join(' ')}` : ''}` }) });
    setTr({ headline: t.headline, warnings: t.warnings });
    router.push(`/articles/${created.id}`);
  }
  const [heads, setHeads] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const payload = () => JSON.stringify({ articleId, language, headline, text: plain(body) });
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3 text-[13px]" data-testid="assist-panel">
      <button className="w-full border border-border px-3 py-1.5 font-semibold hover:bg-warm disabled:opacity-50" disabled={busy} onClick={() => run(async () => setRes(await api<Check>('/assist/check', { method: 'POST', body: payload() })))}>
        Check for duplicates &amp; suggest tags
      </button>
      {res && (
        <>
          <div>
            <p className="font-semibold">Similar stories</p>
            {res.duplicates.length ? (
              <ul className="mt-1 space-y-1">
                {res.duplicates.map((d) => (
                  <li key={d.id} className="border-l-2 border-[#a6814d] pl-2">
                    <Link href={`/articles/${d.id}`} className="underline">{d.headline}</Link>
                    <span className="block text-[11.5px] text-ink-2">
                      text {d.bodySimilarity}% · headline {d.headlineSimilarity}% · {d.status.toLowerCase()}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-2" data-testid="no-duplicates">No similar story found.</p>
            )}
          </div>
          <div>
            <p className="font-semibold">Suggested tags</p>
            {res.tags.filter((t) => !tagIds.includes(t.id)).length ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {res.tags.filter((t) => !tagIds.includes(t.id)).map((t) => (
                  <button key={t.id} disabled={!editable} onClick={() => onAddTag(t)} className="border border-border px-2 py-0.5 hover:bg-warm">+ {t.name}</button>
                ))}
              </div>
            ) : (
              <p className="text-ink-2">None beyond the tags already set.</p>
            )}
          </div>
          <div>
            <p className="font-semibold">Likely sections</p>
            {res.categories.length ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {res.categories.map((c) => (
                  <button key={c.id} disabled={!editable || c.id === categoryId} onClick={() => onSetCategory(c.id)} className="border border-border px-2 py-0.5 hover:bg-warm disabled:opacity-60">
                    {c.id === categoryId ? '✓ ' : ''}
                    {c.name}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-ink-2">Not enough earlier stories to suggest a section.</p>
            )}
          </div>
          <p className="text-[11.5px] text-ink-2">{res.method}</p>
        </>
      )}
      <div className="space-y-2 border-t border-border pt-3">
        <button className={btn} disabled={busy} onClick={() => run(async () => setIssues((await api<{ issues: Issue[] }>('/assist/grammar', { method: 'POST', body: payload() })).issues))}>
          Check grammar &amp; style
        </button>
        {issues && (
          issues.length ? (
            <ul className="max-h-64 space-y-1.5 overflow-auto" data-testid="grammar-issues">
              {issues.map((i, n) => (
                <li key={n} className="border-l-2 border-brand-red pl-2">
                  {i.message}
                  {i.excerpt && <span className="block text-[11.5px] text-ink-2">“{i.excerpt}”</span>}
                  {i.suggestion && <span className="block text-[11.5px]">Suggestion: <strong>{i.suggestion}</strong></span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-ink-2" data-testid="grammar-ok">No problems found by the built-in checks.</p>
          )
        )}
        <button className={btn} disabled={busy} onClick={() => run(async () => setSum((await api<{ summary: string }>('/assist/summary', { method: 'POST', body: JSON.stringify({ language, text: plain(body), sentences: 2 }) })).summary))}>
          Suggest a summary
        </button>
        {sum !== null && (
          <div className="border border-border bg-warm p-2">
            <p>{sum || 'The story is too short to summarise.'}</p>
            {sum && props.onUseSummary && <button className="mt-1 text-navy underline disabled:opacity-50" disabled={!editable} onClick={() => props.onUseSummary!(sum)}>Use as summary</button>}
            <p className="mt-1 text-[11.5px] text-ink-2">Built from the story’s own sentences; edit before use.</p>
          </div>
        )}
        <button className={btn} disabled={busy} onClick={() => run(async () => setSeo(await api<Seo>('/assist/seo', { method: 'POST', body: JSON.stringify({ language, headline, text: plain(body), summary: props.summary ?? null, seoTitle: props.seoTitle ?? null, seoDescription: props.seoDescription ?? null, slug: props.slug ?? null, hasImage: props.hasImage ?? false, imageAlt: props.imageAlt ?? null, tagCount: tagIds.length }) })))}>
          SEO check
        </button>
        {seo && (
          <div className="space-y-1" data-testid="seo-result">
            <p className="font-semibold">Score {seo.score}/100</p>
            <ul className="space-y-1">
              {seo.checks.map((c) => (
                <li key={c.label}>
                  <span className={c.ok ? 'text-success' : 'text-[#a35a00]'}>{c.ok ? '✓' : '!'}</span> {c.label}
                  {c.advice && <span className="block pl-3 text-[11.5px] text-ink-2">{c.advice}</span>}
                </li>
              ))}
            </ul>
            <p className="pt-1 font-semibold">Suggested search title</p>
            <p>{seo.suggestions.seoTitle} {props.onUseSeoTitle && <button className="text-navy underline disabled:opacity-50" disabled={!editable} onClick={() => props.onUseSeoTitle!(seo.suggestions.seoTitle)}>Use</button>}</p>
            <p className="pt-1 font-semibold">Suggested search description</p>
            <p>{seo.suggestions.seoDescription} {props.onUseSeoDescription && <button className="text-navy underline disabled:opacity-50" disabled={!editable} onClick={() => props.onUseSeoDescription!(seo.suggestions.seoDescription)}>Use</button>}</p>
            {seo.suggestions.keywords.length > 0 && <p className="text-[11.5px] text-ink-2">Main words: {seo.suggestions.keywords.join(', ')}</p>}
          </div>
        )}
      </div>
      {ai?.enabled && (
        <div className="border-t border-border pt-3">
          <button className="w-full border border-border px-3 py-1.5 font-semibold hover:bg-warm disabled:opacity-50" disabled={busy || !editable} onClick={() => run(async () => setHeads((await api<{ suggestions: string[] }>('/assist/headlines', { method: 'POST', body: payload() })).suggestions))}>
            Headline ideas (local AI · {ai.model})
          </button>
          {heads && (
            <ul className="mt-2 space-y-1">
              {heads.map((h) => (
                <li key={h} className="flex items-start justify-between gap-2">
                  <span>{h}</span>
                  <button className="shrink-0 text-navy underline" onClick={() => onUseHeadline(h)}>Use</button>
                </li>
              ))}
              <li className="text-[11.5px] text-[#7a5a2a]">AI suggestions — check every fact against the story before using one.</li>
            </ul>
          )}
          {!props.hasCounterpart && (
            <>
              <button className={`${btn} mt-2`} disabled={busy} onClick={() => run(translateDraft)} data-testid="translate-draft">
                Create {language === 'en' ? 'Hindi' : 'English'} draft (local AI translation)
              </button>
              <p className="mt-1 text-[11.5px] text-ink-2">Creates a linked draft in the other language for a fluent editor to check line by line. Nothing is submitted or published.</p>
              {tr && <p className="text-[11.5px]">Draft created: {tr.headline}</p>}
            </>
          )}
        </div>
      )}
      {msg && <p className="text-danger">{msg}</p>}
    </div>
  );
}

/** Caption ideas for a photo from a local vision model (only when the Super Admin has switched local AI on). */
export function CaptionIdeas({ mediaId, language, disabled, onUse }: { mediaId: string; language: 'en' | 'hi'; disabled?: boolean; onUse: (c: string) => void }) {
  const { data: ai } = useApi<{ enabled: boolean; visionModel?: string }>('/settings/ai');
  const [ideas, setIdeas] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!ai?.enabled) return null;
  return (
    <div className="text-[12.5px]">
      <button
        type="button"
        className="text-navy underline disabled:opacity-50"
        disabled={busy || disabled}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          try {
            setIdeas((await api<{ suggestions: string[] }>('/assist/caption', { method: 'POST', body: JSON.stringify({ mediaId, language }) })).suggestions);
          } catch (e) {
            setMsg(errorMessage(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Looking at the photo…' : `Caption ideas (local AI${ai.visionModel ? ` · ${ai.visionModel}` : ''})`}
      </button>
      {ideas && (
        <ul className="mt-1 space-y-1">
          {ideas.map((c) => (
            <li key={c} className="flex items-start justify-between gap-2">
              <span>{c}</span>
              <button type="button" className="shrink-0 text-navy underline" onClick={() => onUse(c)}>Use</button>
            </li>
          ))}
          <li className="text-[11.5px] text-[#7a5a2a]">Describes only what is visible. Add who, where and when from your own reporting.</li>
        </ul>
      )}
      {msg && <p className="text-danger">{msg}</p>}
    </div>
  );
}
