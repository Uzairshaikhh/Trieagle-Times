'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { type ArticleFooter, COMPLIANCE_DISCLAIMER, CONTACT_FIELDS, OPTIONAL_CONTACT_FIELDS, SITE_PAGE_NAMES, fillContact, hasGaps, pageGaps, type PageGaps, type SiteContact, type SitePageKey } from '@trieagle/shared';
import { PageHeader } from '@/components/PageHeader';
import { Notice, TextArea } from '@/components/Kit';
import { RichTextEditor } from '@/components/RichTextEditor';
import { api, ApiError } from '@/lib/api-client';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';

interface Row {
  language: 'en' | 'hi';
  key: SitePageKey;
  title: string | null;
  status: string | null;
  updatedAt: string | null;
  body: unknown;
  legal: boolean;
  source: string | null;
  publishedAt: string | null;
  legalReviewedAt: string | null;
  legalReviewNote: string | null;
  gaps: PageGaps | null;
}
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
const publicPath = (r: { language: string; key: string }) => (r.key === 'contact' || r.key === 'advertise' ? `/${r.language}/${r.key}` : `/${r.language}/page/${r.key}`);

function Gaps({ gaps }: { gaps: PageGaps }) {
  if (!hasGaps(gaps)) return <Notice tone="success">Nothing missing — every placeholder on this page has a value.</Notice>;
  const label = (k: string) => CONTACT_FIELDS.find((f) => f.key === k)?.label ?? k;
  return (
    <div className="border-l-[3px] border-warning bg-warning-tint px-4 py-3 text-[13.5px]" data-testid="page-gaps">
      <p className="font-semibold">Before this page can be published:</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {gaps.missingFields.map((k) => <li key={k}>Fill in <strong>{label(k)}</strong> under Contact details.</li>)}
        {gaps.toProvide.map((t) => <li key={t}>Replace the note <strong>[[TO PROVIDE: {t}]]</strong> with your own text.</li>)}
        {gaps.unknownFields.map((k) => <li key={k}>Unknown placeholder <code>{`{{${k}}}`}</code> — check the spelling.</li>)}
      </ul>
    </div>
  );
}

/** Super Admin: the publisher's contact details used across the pages (never invented). */
function ContactDetails({ contact, canEdit, onSaved }: { contact: SiteContact; canEdit: boolean; onSaved: () => void }) {
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const values = Object.fromEntries(CONTACT_FIELDS.map((x) => [x.key, String(f.get(x.key) ?? '')]));
    try {
      await api('/settings/site-contact', { method: 'PUT', body: JSON.stringify({ values }) });
      setMsg({ tone: 'success', text: 'Contact details saved. Every page that uses them is updated.' });
      onSaved();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }
  const groups = [...new Set(CONTACT_FIELDS.map((f) => f.group))];
  return (
    <form onSubmit={save} className="space-y-6" data-testid="contact-details-form">
      <p className="text-[13.5px] text-ink-2">
        These details fill the <code>{'{{…}}'}</code> placeholders on every page, so you can change an email address or the Grievance Officer here without editing the pages. Nothing is filled in for you: enter only real, current details. Empty optional fields show a standard sentence instead.
      </p>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {groups.map((g) => (
        <fieldset key={g} className="grid gap-4 border-t border-border pt-4 md:grid-cols-2">
          <legend className="pr-2 text-[12px] font-bold uppercase tracking-[0.12em] text-ink-2">{g}</legend>
          {CONTACT_FIELDS.filter((f) => f.group === g).map((f) =>
            f.kind === 'multiline' ? (
              <div key={f.key} className="md:col-span-2">
                <TextArea label={`${f.label}${f.key in OPTIONAL_CONTACT_FIELDS ? ' (optional)' : ''}`} hint={f.hint} name={f.key} rows={3} defaultValue={contact[f.key] ?? ''} readOnly={!canEdit} />
              </div>
            ) : (
              <Field key={f.key} label={`${f.label}${f.key in OPTIONAL_CONTACT_FIELDS ? ' (optional)' : ''}`} hint={f.hint} name={f.key} type={f.kind === 'email' ? 'email' : f.kind === 'phone' ? 'tel' : 'text'} defaultValue={contact[f.key] ?? ''} readOnly={!canEdit} />
            ),
          )}
        </fieldset>
      ))}
      {canEdit ? <Button type="submit">Save contact details</Button> : <p className="text-[13px] text-ink-2">Only a Super Admin can change contact details.</p>}
    </form>
  );
}

/** The disclaimer and "stay connected" block printed after every story, per language, with optional notes per section. */
function StoryFooterEditor({ canEdit }: { canEdit: boolean }) {
  const { data, reload } = useApi<ArticleFooter>('/settings/article-footer');
  const [draft, setDraft] = useState<ArticleFooter | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const f = draft ?? data;
  if (!f) return <p className="text-ink-2">Loading…</p>;
  const upd = (l: 'en' | 'hi', fn: (x: ArticleFooter['en']) => ArticleFooter['en']) => setDraft({ ...f, [l]: fn(f[l]) });
  const box = 'w-full border border-border px-2 py-1.5 text-[14px]';
  return (
    <div className="max-w-4xl space-y-6" data-testid="story-footer-editor">
      <p className="text-[13.5px] text-ink-2">Printed after every story on the website: the advisory (or a section’s own note), the disclaimer, and “stay connected” with the website address and your general email (from Contact details). The wording below is a starting draft — change it to your own; have the disclaimer checked by your legal adviser.</p>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {(['en', 'hi'] as const).map((l) => (
        <fieldset key={l} className="space-y-2 border border-border bg-paper p-4" lang={l}>
          <legend className="px-1 text-[13px] font-semibold uppercase tracking-wider">{l === 'en' ? 'English' : 'Hindi'}</legend>
          <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" checked={f[l].enabled} disabled={!canEdit} onChange={(e) => upd(l, (x) => ({ ...x, enabled: e.target.checked }))} /> Show after every {l === 'en' ? 'English' : 'Hindi'} story</label>
          <p className="pt-1 text-[13px] font-semibold">Advisory — after every story (leave the text empty for none)</p>
          <input aria-label={`Advisory heading (${l})`} className={box} value={f[l].advisory.heading} disabled={!canEdit} onChange={(e) => upd(l, (x) => ({ ...x, advisory: { ...x.advisory, heading: e.target.value } }))} />
          <textarea aria-label={`Advisory text (${l})`} className={box} rows={3} value={f[l].advisory.text} disabled={!canEdit} onChange={(e) => upd(l, (x) => ({ ...x, advisory: { ...x.advisory, text: e.target.value } }))} />
          <p className="pt-1 text-[13px] font-semibold">Disclaimer</p>
          <input aria-label={`Disclaimer heading (${l})`} className={box} value={f[l].disclaimer.heading} disabled={!canEdit} onChange={(e) => upd(l, (x) => ({ ...x, disclaimer: { ...x.disclaimer, heading: e.target.value } }))} />
          <textarea aria-label={`Disclaimer text (${l})`} className={box} rows={5} value={f[l].disclaimer.text} disabled={!canEdit} onChange={(e) => upd(l, (x) => ({ ...x, disclaimer: { ...x.disclaimer, text: e.target.value } }))} />
          <input aria-label={`Closing heading (${l})`} className={box} value={f[l].closing.heading} disabled={!canEdit} onChange={(e) => upd(l, (x) => ({ ...x, closing: { ...x.closing, heading: e.target.value } }))} />
          <input aria-label={`Closing line (${l})`} className={box} value={f[l].closing.text} disabled={!canEdit} onChange={(e) => upd(l, (x) => ({ ...x, closing: { ...x.closing, text: e.target.value } }))} />
          <p className="pt-2 text-[13px] font-semibold">A different note for one section (replaces the advisory there)</p>
          {Object.entries(f[l].sections).map(([slug, t]) => (
            <div key={slug} className="space-y-1 border-l-[3px] border-border pl-3">
              <div className="flex items-center justify-between text-[12.5px] text-ink-2"><span>Section: <strong>{slug}</strong></span>{canEdit && <button type="button" className="text-danger underline" onClick={() => upd(l, (x) => ({ ...x, sections: Object.fromEntries(Object.entries(x.sections).filter(([k]) => k !== slug)) }))}>Remove</button>}</div>
              <input aria-label={`${slug} note heading (${l})`} className={box} value={t.heading} disabled={!canEdit} onChange={(e) => upd(l, (x) => ({ ...x, sections: { ...x.sections, [slug]: { ...t, heading: e.target.value } } }))} />
              <textarea aria-label={`${slug} note text (${l})`} className={box} rows={3} value={t.text} disabled={!canEdit} onChange={(e) => upd(l, (x) => ({ ...x, sections: { ...x.sections, [slug]: { ...t, text: e.target.value } } }))} />
            </div>
          ))}
          {canEdit && (
            <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); const slug = String(new FormData(e.currentTarget).get('slug') ?? '').trim().toLowerCase(); if (/^[a-z0-9-]{2,40}$/.test(slug) && !f[l].sections[slug]) upd(l, (x) => ({ ...x, sections: { ...x.sections, [slug]: { heading: '', text: '' } } })); e.currentTarget.reset(); }}>
              <Field label="Add a note for section (its web address, e.g. legal, ipr, national)" name="slug" className="w-80" />
              <Button size="sm" type="submit" variant="secondary">Add</Button>
            </form>
          )}
        </fieldset>
      ))}
      {canEdit && (
        <Button
          disabled={!draft}
          onClick={async () => {
            try {
              await api('/settings/article-footer', { method: 'PUT', body: JSON.stringify(draft) });
              setDraft(null);
              await reload();
              setMsg({ tone: 'success', text: 'Saved. Every story shows the new text.' });
            } catch (e) {
              setMsg({ tone: 'error', text: errorMessage(e) });
            }
          }}
        >
          Save
        </Button>
      )}
    </div>
  );
}

export default function PagesPage() {
  const { can } = useAuth();
  const { data, reload } = useApi<Row[]>('/pages');
  const { data: contact, reload: reloadContact } = useApi<SiteContact>('/settings/site-contact');
  const [tab, setTab] = useState<'pages' | 'contact' | 'footer'>('pages');
  const [sel, setSel] = useState<Row | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState<unknown>(null);
  const [key, setKey] = useState(0);
  const [preview, setPreview] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [reviewNote, setReviewNote] = useState('');
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const canPublish = can('pages.publish');
  const canEdit = can('pages.update');

  const open = (r: Row) => {
    setSel(r);
    setTitle(r.title ?? SITE_PAGE_NAMES[r.key][r.language]);
    setBody(r.body ?? { type: 'doc', content: [] });
    setKey((k) => k + 1);
    setPreview(false);
    setReviewed(false);
    setReviewNote('');
    setMsg(null);
  };
  const gaps = useMemo(() => (sel ? pageGaps(body, title, contact ?? {}) : null), [sel, body, title, contact]);

  const save = async (status: 'DRAFT' | 'PUBLISHED') => {
    if (!sel) return;
    try {
      await api(`/pages/${sel.language}/${sel.key}`, { method: 'PUT', body: JSON.stringify({ title, body, status, legalReviewConfirmed: sel.legal ? reviewed : undefined, legalReviewNote: sel.legal ? reviewNote : undefined }) });
      setMsg({ tone: 'success', text: status === 'PUBLISHED' ? 'Published — the page is live and linked in the website footer.' : 'Saved as a draft (not shown on the website).' });
      const rows = await reload();
      const fresh = (rows as Row[] | undefined)?.find((x) => x.key === sel.key && x.language === sel.language);
      if (fresh) setSel(fresh);
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof ApiError ? e.message : errorMessage(e) });
    }
  };
  const restore = async () => {
    if (!sel || !window.confirm('Replace the text in the editor with the TRIEAGLE TIMES starting draft? Nothing is saved until you choose Save or Publish.')) return;
    const d = await api<{ title: string; body: unknown }>(`/pages/${sel.language}/${sel.key}/draft`);
    setTitle(d.title);
    setBody(d.body);
    setKey((k) => k + 1);
    setMsg({ tone: 'info', text: 'Starting draft loaded into the editor. Review it, then save.' });
  };

  return (
    <>
      <PageHeader
        kicker="Website"
        title="Pages & policies"
        description="About, Contact, Advertise and the policy pages, in English and Hindi. Starting drafts are provided; they stay unpublished until a Super Admin publishes them. Legal pages need your legal adviser’s review before publishing."
      />
      <div role="tablist" className="mb-6 flex gap-1 border-b border-border">
        {(['pages', 'contact', 'footer'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx('-mb-px border-b-2 px-4 py-2 text-[14px] font-semibold', tab === t ? 'border-navy text-ink' : 'border-transparent text-ink-2 hover:text-ink')}>
            {t === 'pages' ? 'Pages' : t === 'contact' ? 'Contact details' : 'After every story'}
          </button>
        ))}
      </div>

      {tab === 'footer' ? (
        <StoryFooterEditor canEdit={canPublish} />
      ) : tab === 'contact' ? (
        contact && <ContactDetails contact={contact} canEdit={canPublish} onSaved={() => void reloadContact()} />
      ) : (
        <div className="grid gap-8 xl:grid-cols-[320px_minmax(0,1fr)]">
          <ul className="self-start divide-y divide-border border-y border-border bg-paper" data-testid="page-list">
            {data?.map((r) => (
              <li key={`${r.language}-${r.key}`}>
                <button onClick={() => open(r)} className={cx('flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13.5px] hover:bg-warm', sel?.key === r.key && sel.language === r.language && 'bg-warm font-semibold')}>
                  <span>
                    {SITE_PAGE_NAMES[r.key].en} <span className="text-ink-2">· {r.language.toUpperCase()}</span>
                  </span>
                  <span className="flex shrink-0 gap-1">
                    {r.status === 'PUBLISHED' ? <Badge tone="success">live</Badge> : r.status ? <Badge tone="neutral">draft</Badge> : <span className="text-[11px] text-ink-2">empty</span>}
                    {r.status !== 'PUBLISHED' && r.gaps && hasGaps(r.gaps) && <Badge tone="warning">needs info</Badge>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {sel ? (
            <div className="min-w-0 space-y-4" lang={sel.language}>
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
                <span>{sel.status === 'PUBLISHED' ? 'Live' : 'Draft — not on the website'}</span>
                {sel.source === 'PLATFORM_DRAFT' && <Badge tone="gold">starting draft — review before use</Badge>}
                {sel.legal && <Badge tone="red">legal page</Badge>}
                {sel.status === 'PUBLISHED' && <a className="text-navy underline" href={`${SITE}${publicPath(sel)}`} target="_blank" rel="noreferrer">View on website ↗</a>}
              </div>
              {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
              {gaps && <Gaps gaps={gaps} />}
              <Field label="Page title" name="title" value={title} onChange={(e) => setTitle(e.target.value)} readOnly={!canEdit} />
              <div className="flex gap-2">
                <Button variant={preview ? 'secondary' : 'primary'} onClick={() => setPreview(false)}>Edit</Button>
                <Button variant={preview ? 'primary' : 'secondary'} onClick={() => setPreview(true)}>Preview with contact details</Button>
              </div>
              {preview ? (
                <div className="border border-border bg-paper p-4" data-testid="page-preview">
                  <RichTextEditor key={`p${key}-${JSON.stringify(contact).length}`} value={fillContact(body, contact ?? {}, sel.language)} onChange={() => undefined} language={sel.language} editable={false} />
                </div>
              ) : (
                <RichTextEditor key={key} value={body} onChange={setBody} language={sel.language} editable={canEdit} />
              )}
              <details className="text-[13px]">
                <summary className="cursor-pointer font-semibold">Placeholders you can use</summary>
                <p className="mt-2 text-ink-2">Type these exactly; they are replaced on the website with your Contact details. Use <code>[[TO PROVIDE: …]]</code> for anything you still need to write — the page cannot be published while one remains.</p>
                <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                  {CONTACT_FIELDS.map((f) => (
                    <li key={f.key}>
                      <code>{`{{${f.key}}}`}</code> <span className="text-ink-2">— {f.label}</span>
                    </li>
                  ))}
                </ul>
              </details>
              {sel.legal && (
                <div className="space-y-3 border-l-[3px] border-gold bg-paper px-4 py-3 text-[13px]">
                  <p>{COMPLIANCE_DISCLAIMER}</p>
                  <p>The starting draft is not legal advice. Have it reviewed against current Indian law (including the IT Act, 2000, the IT Rules, 2021 and the Digital Personal Data Protection Act, 2023) before publishing.</p>
                  {sel.legalReviewedAt && <p className="text-ink-2">Last published after legal review: {sel.legalReviewNote} (recorded {fmtDateTime(sel.legalReviewedAt)})</p>}
                  {canPublish && (
                    <>
                      <label className="flex items-start gap-2">
                        <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} className="mt-0.5" data-testid="legal-confirm" />
                        <span>I confirm this text has been reviewed and approved by our legal adviser for publication.</span>
                      </label>
                      <Field label="Reviewed by and date" name="reviewNote" placeholder="e.g. Adv. A. Sharma, 3 December 2026" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
                    </>
                  )}
                </div>
              )}
              {canEdit && (
                <div className="flex flex-wrap gap-2">
                  {canPublish && (
                    <Button onClick={() => void save('PUBLISHED')} disabled={!!gaps && hasGaps(gaps)}>
                      Publish
                    </Button>
                  )}
                  <Button variant="secondary" onClick={() => void save('DRAFT')}>
                    {sel.status === 'PUBLISHED' ? 'Unpublish (save as draft)' : 'Save draft'}
                  </Button>
                  <Button variant="ghost" onClick={() => void restore()}>
                    Restore starting draft
                  </Button>
                </div>
              )}
              {!canPublish && canEdit && <p className="text-[12.5px] text-ink-2">You can edit and save drafts. A Super Admin reviews and publishes them.</p>}
              {sel.updatedAt && <p className="text-[12px] text-ink-2">Last saved {fmtDateTime(sel.updatedAt)}</p>}
            </div>
          ) : (
            <div className="space-y-3 text-[13.5px] text-ink-2">
              <p>Choose a page to edit.</p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>Fill in <strong>Contact details</strong> (real names, emails and addresses only).</li>
                <li>Open each page, replace any <code>[[TO PROVIDE: …]]</code> notes, and adjust the text.</li>
                <li>Have the legal pages reviewed by your legal adviser.</li>
                <li>Publish. Published pages are linked in the website footer automatically.</li>
              </ol>
            </div>
          )}
        </div>
      )}
    </>
  );
}
