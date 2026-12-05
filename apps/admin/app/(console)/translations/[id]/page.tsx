'use client';

import { useLeaveGuard } from '@/lib/use-leave-guard';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { Badge, Button } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { STATUS } from '@/lib/translation-ui';

type Para = { kind: string; text?: string; node?: unknown };
type Fields = Record<string, string | string[] | Para[]>;
interface T {
  id: string; subjectType: string; subjectId: string; sourceLang: string; targetLang: string; status: string; displayStatus: string; version: number;
  fields: Fields | null; publishedFields: Fields | null; source: Fields | null; warnings: string[] | null; error: string | null; engine: string | null; model: string | null;
  sourceTitle: string; sensitive: boolean; sourceLive: boolean; outdated: boolean; publishedVersion: number | null; publishedAt: string | null;
  versions: { id: string; version: number; origin: string; engine: string | null; model: string | null; note: string | null; createdAt: string; by: string | null }[];
  people: { requestedBy: string | null; editedBy: string | null; approvedBy: string | null; publishedBy: string | null };
}
interface Lang { code: string; name: string; direction: string }
const LABEL: Record<string, string> = { headline: 'Headline', subheadline: 'Sub-headline', summary: 'Summary', seoTitle: 'Search title', seoDescription: 'Search description', caption: 'Photo caption', body: 'Story', title: 'Title', description: 'Description', name: 'Name', captions: 'Photo captions' };

/** Side-by-side review of one translation: edit, mark reviewed, approve, publish; full history. */
export default function TranslationReview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useAuth();
  const { data: t, reload } = useApi<T>(`/translations/${id}`);
  const { data: langs } = useApi<Lang[]>('/translation/languages');
  const [draft, setDraft] = useState<Fields | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const [ver, setVer] = useState<{ version: number; fields: Fields } | null>(null);
  useEffect(() => setDraft(t?.fields ? JSON.parse(JSON.stringify(t.fields)) : null), [t?.fields, t?.version]);
  useEffect(() => {
    if (!t || !['QUEUED', 'TRANSLATING'].includes(t.status)) return;
    const h = setInterval(() => void reload(), 4000);
    return () => clearInterval(h);
  }, [t?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  // Before any early return (hooks must always run in the same order).
  useLeaveGuard(Boolean(t && draft && JSON.stringify(draft) !== JSON.stringify(t.fields)), 'You have unsaved changes in this translation. Leave without saving?');
  if (!t) return <p className="text-[13px] text-ink-2">Loading…</p>;
  const tl = langs?.find((l) => l.code === t.targetLang);
  const sl = langs?.find((l) => l.code === t.sourceLang);
  const dirty = JSON.stringify(draft) !== JSON.stringify(t.fields);
  const native = ['en', 'hi'].includes(t.targetLang);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      await reload();
      setMsg({ tone: 'success', text: ok });
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  };
  const setField = (k: string, v: string, i?: number) =>
    setDraft((d) => {
      if (!d) return d;
      const n = { ...d };
      if (i === undefined) n[k] = v;
      else n[k] = (n[k] as (string | Para)[]).map((x, j) => (j !== i ? x : typeof x === 'string' ? v : { ...x, text: v })) as Fields[string];
      return n;
    });
  const rows = Object.entries(t.source ?? {});
  const text = (x: string | Para) => (typeof x === 'string' ? x : x.kind === 'embed' ? '' : (x.text ?? ''));

  return (
    <>
      <PageHeader
        kicker={`Translation · ${sl?.name ?? t.sourceLang} → ${tl?.name ?? t.targetLang}`}
        title={t.sourceTitle}
        description={<>Status: <Badge tone={STATUS[t.displayStatus]?.tone ?? 'neutral'}>{STATUS[t.displayStatus]?.label ?? t.displayStatus}</Badge> · version {t.version}{t.model ? ` · ${t.model}` : ''}{t.sensitive ? ' · sensitive content: a second person must approve' : ''}{t.publishedVersion ? ` · live: version ${t.publishedVersion} (${fmtDateTime(t.publishedAt)})` : ''}</>}
        actions={<Link href="/translations" className="text-[13px] font-semibold text-navy hover:underline">← All translations</Link>}
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {t.error && <Notice>{t.error}</Notice>}
      {t.outdated && <Notice tone="info">The original changed after this translation was made. Translate it again; the live version stays online until a new one is approved.</Notice>}
      {!t.sourceLive && <Notice tone="info">The original is not published, so the translation is not shown on the website.</Notice>}
      {['QUEUED', 'TRANSLATING'].includes(t.status) && <Notice tone="info">The translation server is working on it…</Notice>}
      {t.warnings && t.warnings.length > 0 && (
        <div className="mb-4 border-l-[3px] border-warning bg-warning-tint px-4 py-2 text-[13px]" data-testid="translation-warnings">
          <p className="font-semibold">Check these before approving</p>
          <ul className="list-disc ps-5">{t.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}
      <div className="mb-4 flex flex-wrap gap-2">
        {can('translations.review') && t.fields && <Button size="sm" disabled={!dirty} onClick={() => void run(() => api(`/translations/${id}`, { method: 'PATCH', body: JSON.stringify({ fields: draft }) }), 'Your corrections were saved as a new version.')}>Save corrections</Button>}
        {can('translations.review') && t.status === 'NEEDS_REVIEW' && !dirty && <Button size="sm" variant="secondary" onClick={() => void run(() => api(`/translations/${id}/reviewed`, { method: 'POST' }), 'Marked as reviewed by you.')}>I have reviewed it</Button>}
        {can('translations.approve') && t.status === 'NEEDS_REVIEW' && !dirty && <Button size="sm" onClick={() => void run(() => api(`/translations/${id}/approve`, { method: 'POST' }), 'Approved.')}>Approve</Button>}
        {can('translations.publish') && t.status === 'APPROVED' && !native && <Button size="sm" onClick={() => void run(() => api(`/translations/${id}/publish`, { method: 'POST' }), 'Published on the website.')}>Publish</Button>}
        {can('translations.publish') && can('articles.create') && t.status === 'APPROVED' && native && t.subjectType === 'ARTICLE' && <Button size="sm" onClick={() => void run(async () => { const r = await api<{ articleId: string }>(`/translations/${id}/create-article`, { method: 'POST' }); window.location.href = `/articles/${r.articleId}`; }, 'Article draft created.')}>Create {t.targetLang === 'hi' ? 'Hindi' : 'English'} article draft</Button>}
        {can('translations.publish') && t.publishedFields && <Button size="sm" variant="ghost" onClick={() => window.confirm('Take the translation off the website?') && void run(() => api(`/translations/${id}/unpublish`, { method: 'POST' }), 'Taken off the website.')}>Unpublish</Button>}
        {can('translations.create') && !['QUEUED', 'TRANSLATING'].includes(t.status) && <Button size="sm" variant="ghost" onClick={() => void run(() => api(`/translations/${id}/retry`, { method: 'POST' }), 'Queued again.')}>Translate again</Button>}
      </div>
      <p className="mb-2 text-[12px] text-ink-2">Requested by {t.people.requestedBy ?? '—'} · reviewed/edited by {t.people.editedBy ?? '—'} · approved by {t.people.approvedBy ?? '—'} · published by {t.people.publishedBy ?? '—'}</p>

      {draft && (
        <div className="space-y-5" data-testid="side-by-side">
          {rows.map(([k, src]) => (
            <section key={k} className="border border-border bg-paper p-3">
              <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wider">{LABEL[k] ?? k}</h2>
              {typeof src === 'string' ? (
                <div className="grid gap-3 md:grid-cols-2">
                  <p className="text-[14px] text-ink-2" lang={t.sourceLang}>{src}</p>
                  <textarea value={String(draft[k] ?? '')} onChange={(e) => setField(k, e.target.value)} lang={t.targetLang} dir={tl?.direction ?? 'ltr'} rows={Math.max(2, Math.ceil(src.length / 70))} disabled={!can('translations.review')} className="w-full border border-border px-2 py-1 text-[15px]" aria-label={`${LABEL[k] ?? k} (translation)`} />
                </div>
              ) : (
                <div className="space-y-2">
                  {(src as (string | Para)[]).map((x, i) => (typeof x !== 'string' && x.kind === 'embed' ? (
                    <p key={i} className="text-[12px] italic text-ink-2">[embedded video/photo — kept as in the original]</p>
                  ) : (
                    <div key={i} className="grid gap-3 md:grid-cols-2">
                      <p className="text-[14px] text-ink-2" lang={t.sourceLang}>{text(x)}</p>
                      <textarea value={text((draft[k] as (string | Para)[])[i] ?? '')} onChange={(e) => setField(k, e.target.value, i)} lang={t.targetLang} dir={tl?.direction ?? 'ltr'} rows={Math.max(2, Math.ceil(text(x).length / 70))} disabled={!can('translations.review')} className="w-full border border-border px-2 py-1 text-[15px]" aria-label={`${LABEL[k] ?? k} ${i + 1} (translation)`} />
                    </div>
                  )))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      <h2 className="mb-2 mt-8 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">History</h2>
      <ul className="space-y-1 text-[13px]" data-testid="translation-history">
        {t.versions.map((v) => (
          <li key={v.id}>
            <button type="button" className="text-navy hover:underline" onClick={async () => setVer({ version: v.version, fields: (await api<{ fields: Fields }>(`/translations/${id}/versions/${v.version}`)).fields })}>Version {v.version}</button>
            {' '}· {v.origin === 'MACHINE' ? `machine (${v.model ?? v.engine})` : `edited by ${v.by ?? 'someone'}`} · {fmtDateTime(v.createdAt)}{t.publishedVersion === v.version ? ' · live on the website' : ''}
          </li>
        ))}
      </ul>
      <Drawer open={!!ver} title={`Version ${ver?.version ?? ''}`} onClose={() => setVer(null)} width={640}>
        {ver && Object.entries(ver.fields).map(([k, v]) => (
          <div key={k} className="mb-3 text-[14px]" lang={t.targetLang} dir={tl?.direction ?? 'ltr'}>
            <p className="text-[12px] font-semibold uppercase text-ink-2">{LABEL[k] ?? k}</p>
            {typeof v === 'string' ? <p>{v}</p> : (v as (string | Para)[]).map((x, i) => <p key={i} className="mb-1">{text(x)}</p>)}
          </div>
        ))}
      </Drawer>
    </>
  );
}
