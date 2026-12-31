'use client';

import { PhotoAltEditor } from '@/components/PhotoAltEditor';
import { useLeaveGuard } from '@/lib/use-leave-guard';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AssistPanel, CaptionIdeas } from '@/components/AssistPanel';
import { SimilarStories } from '@/components/SimilarStories';
import { AlertPanel } from '@/components/AlertPanel';
import { ExpandPanel, type AiExpansion } from '@/components/ExpandPanel';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { slugify } from '@trieagle/validation';
import { RichTextEditor } from '@/components/RichTextEditor';
import { MediaPicker, type MediaItem } from '@/components/MediaPicker';
import { LangBadge, Notice, Select, StatusBadge, TextArea } from '@/components/Kit';
import { api, ApiError } from '@/lib/api-client';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';
import { sameJson } from '@/lib/stable-json';

interface Tag {
  id: string;
  name: string;
  language: string;
}
interface Article {
  places?: { kind: string; slug: string; name: string }[];
  incidentDate?: string | null;
  photos?: { mediaId: string; caption: string | null; media: MediaItem }[];
  aiExpansion?: AiExpansion | null;
  id: string;
  language: 'en' | 'hi';
  status: string;
  version: number;
  headline: string;
  subheadline: string | null;
  summary: string | null;
  body: unknown;
  slug: string;
  wordCount: number;
  featuredMediaId: string | null;
  featuredMedia: MediaItem | null;
  featuredCaption: string | null;
  featuredCredit: string | null;
  reporterId: string | null;
  categoryId: string;
  subcategoryId: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  editorialNotes: string | null;
  isBreaking: boolean;
  isFeatured: boolean;
  isSponsored: boolean;
  sponsorLabel: string | null;
  firstPublishedAt: string | null;
  publishedAt: string | null;
  scheduledFor: string | null;
  updatedAt: string;
  createdAt: string;
  author: { id: string; displayName: string };
  editor: { id: string; displayName: string } | null;
  tags: Tag[];
  corrections: { id: string; kind: string; note: string; createdAt: string }[];
  storyGroup: { articles: { id: string; language: string; headline: string; status: string }[] } | null;
  versionCount: number;
  permissions: { canEdit: boolean; canCorrect: boolean; canDelete: boolean; actions: { action: string; label: string; commentRequired: boolean }[] };
  publishBlockers: { code: string; message: string }[];
}
interface Cat {
  id: string;
  isActive: boolean;
  name: { en?: string; hi?: string };
  subcategories: { id: string; isActive: boolean; name: { en?: string; hi?: string } }[];
}
interface Reporter {
  id: string;
  displayNameEn: string;
  displayNameHi: string | null;
}

type Draft = Pick<
  Article,
  | 'headline'
  | 'subheadline'
  | 'summary'
  | 'body'
  | 'slug'
  | 'featuredCaption'
  | 'featuredCredit'
  | 'reporterId'
  | 'categoryId'
  | 'subcategoryId'
  | 'seoTitle'
  | 'seoDescription'
  | 'editorialNotes'
  | 'isBreaking'
  | 'isFeatured'
  | 'isSponsored'
  | 'sponsorLabel'
> & { featuredMediaId: string | null; tagIds: string[]; incidentDate: string | null; photos: { mediaId: string; caption: string | null }[] };

const toDraft = (a: Article): Draft => ({
  headline: a.headline,
  subheadline: a.subheadline,
  summary: a.summary,
  body: a.body,
  slug: a.slug,
  featuredMediaId: a.featuredMediaId,
  featuredCaption: a.featuredCaption,
  featuredCredit: a.featuredCredit,
  reporterId: a.reporterId,
  categoryId: a.categoryId,
  subcategoryId: a.subcategoryId,
  seoTitle: a.seoTitle,
  seoDescription: a.seoDescription,
  editorialNotes: a.editorialNotes,
  isBreaking: a.isBreaking,
  isFeatured: a.isFeatured,
  isSponsored: a.isSponsored,
  sponsorLabel: a.sponsorLabel,
  tagIds: a.tags.map((t) => t.id),
  incidentDate: a.incidentDate ?? null,
  photos: (a.photos ?? []).map((p) => ({ mediaId: p.mediaId, caption: p.caption ?? null })),
});

function Panel({ title, children, defaultOpen = true }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details open={defaultOpen} className="group border-b border-border">
      <summary className="flex cursor-pointer list-none items-center justify-between py-3 text-[12px] font-semibold uppercase tracking-wider text-ink">
        {title}
        <span aria-hidden className="text-ink-2 transition-transform group-open:rotate-90">
          ›
        </span>
      </summary>
      <div className="space-y-3 pb-4">{children}</div>
    </details>
  );
}

const Counter = ({ value, max, ideal }: { value: string | null; max: number; ideal?: number }) => {
  const n = value?.length ?? 0;
  return <span className={cx('text-[11px] tabular-nums', n > max ? 'text-danger' : ideal && n > ideal ? 'text-warning' : 'text-ink-2')}>{n}/{max}</span>;
};

/** ISO date → value for <input type="datetime-local"> in the browser's local time. */
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export default function ArticleEditorPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const [article, setArticle] = useState<Article | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [photoPickerOpen, setPhotoPickerOpen] = useState(false);
  // Thumbnails of photos picked in this session (saved ones come with the article).
  const [photoMedia, setPhotoMedia] = useState<Record<string, MediaItem>>({});
  const [pendingAction, setPendingAction] = useState<{ action: string; label: string; commentRequired: boolean } | null>(null);
  const [comment, setComment] = useState('');
  const [scheduleAt, setScheduleAt] = useState('');
  const [publishAt, setPublishAt] = useState(''); // optional date for Publish (past = backdate, future = schedule)
  const [newDate, setNewDate] = useState<string | null>(null); // Change date (published stories)
  const [tagQuery, setTagQuery] = useState('');
  const [tagCache, setTagCache] = useState<Record<string, Tag>>({});
  const [editorKey, setEditorKey] = useState(0);

  const { data: cats } = useApi<Cat[]>('/categories');
  const { data: reporters } = useApi<Reporter[]>('/reporters');
  const { data: tagResults } = useApi<{ items: Tag[] }>(article && tagQuery.trim().length >= 1 ? `/tags?language=${article.language}&q=${encodeURIComponent(tagQuery)}&pageSize=8` : null);
  const { data: history, reload: reloadHistory } = useApi<{ id: string; fromStatus: string | null; toStatus: string; actor: string; comment: string | null; createdAt: string }[]>(`/articles/${id}/history`);
  const { data: versions, reload: reloadVersions } = useApi<{ version: number; changeSummary: string | null; createdAt: string; createdBy: string }[]>(`/articles/${id}/versions`);

  const accept = useCallback((a: Article, resetEditor = false) => {
    setArticle(a);
    setDraft(toDraft(a));
    setTagCache((c) => ({ ...c, ...Object.fromEntries(a.tags.map((t) => [t.id, t])) }));
    setConflict(false);
    if (resetEditor) setEditorKey((k) => k + 1);
  }, []);

  const load = useCallback(async () => {
    try {
      accept(await api<Article>(`/articles/${id}`), true);
    } catch (e) {
      setLoadError(e instanceof ApiError && e.status === 404 ? 'This story does not exist or you do not have access to it.' : errorMessage(e));
    }
  }, [id, accept]);
  useEffect(() => {
    void load();
  }, [load]);

  // Structural comparison: JSONB reorders keys, so string equality would report phantom changes.
  const dirty = useMemo(() => Boolean(article && draft && !sameJson(toDraft(article), draft)), [article, draft]);
  useLeaveGuard(dirty, 'You have unsaved changes in this story. Leave without saving?\n\nChoose Cancel, then Save, to keep them.');

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  const save = useCallback(async () => {
    if (!article || !draft || !dirty) return true;
    setSaving(true);
    setNotice(null);
    const base = toDraft(article);
    const patch = Object.fromEntries(Object.entries(draft).filter(([k, v]) => !sameJson(base[k as keyof Draft], v)));
    try {
      const a = await api<Article>(`/articles/${article.id}`, { method: 'PATCH', body: JSON.stringify({ expectedVersion: article.version, ...patch }) });
      accept(a);
      setNotice({ tone: 'success', text: `Saved as version ${a.version}.` });
      void reloadVersions();
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VERSION_CONFLICT') setConflict(true);
      setNotice({ tone: 'error', text: errorMessage(e) });
      return false;
    } finally {
      setSaving(false);
    }
  }, [article, draft, dirty, accept, reloadVersions]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  async function runAction() {
    if (!article || !pendingAction) return;
    if (dirty && !(await save())) return; // never transition with unsaved edits
    try {
      // Publish with a chosen date: a past date backdates the story; a future date schedules it.
      const chosen = pendingAction.action === 'publish' && publishAt ? new Date(publishAt) : null;
      const future = chosen && chosen.getTime() > Date.now() + 60_000;
      const action = future ? 'schedule' : pendingAction.action;
      const a = await api<Article>(`/articles/${article.id}/transitions`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          comment: comment || undefined,
          scheduledFor: action === 'schedule' ? (future ? chosen!.toISOString() : scheduleAt ? new Date(scheduleAt).toISOString() : undefined) : undefined,
          publishedAt: action === 'publish' && chosen ? chosen.toISOString() : undefined,
        }),
      });
      setPublishAt('');
      accept(a, true);
      setNotice({ tone: 'success', text: `${pendingAction.label}: done. The story is now ${a.status.replace(/_/g, ' ').toLowerCase()}.` });
      setPendingAction(null);
      setComment('');
      void reloadHistory();
    } catch (e) {
      setNotice({ tone: 'error', text: errorMessage(e) });
    }
  }

  async function addCorrection(kind: string, note: string) {
    try {
      await api(`/articles/${id}/corrections`, { method: 'POST', body: JSON.stringify({ kind, note }) });
      await load();
      setNotice({ tone: 'success', text: 'Correction published with the story.' });
    } catch (e) {
      setNotice({ tone: 'error', text: errorMessage(e) });
    }
  }

  const [diff, setDiff] = useState<Diff | null>(null);
  async function compare(from: number, to: number) {
    try {
      setDiff(await api<Diff>(`/articles/${id}/compare?from=${from}&to=${to}`));
    } catch (e) {
      setNotice({ tone: 'error', text: errorMessage(e) });
    }
  }
  async function restore(v: number) {
    if (!article || !window.confirm(`Restore version ${v}? This creates a new version; nothing is lost.`)) return;
    try {
      accept(await api<Article>(`/articles/${id}/versions/${v}/restore`, { method: 'POST', body: JSON.stringify({ expectedVersion: article.version }) }), true);
      setNotice({ tone: 'success', text: `Version ${v} restored as a new version.` });
      void reloadVersions();
    } catch (e) {
      setNotice({ tone: 'error', text: errorMessage(e) });
    }
  }

  async function createTag() {
    if (!article || !tagQuery.trim()) return;
    try {
      const t = await api<Tag>('/tags', { method: 'POST', body: JSON.stringify({ language: article.language, name: tagQuery.trim() }) });
      setTagCache((c) => ({ ...c, [t.id]: t }));
      if (draft && !draft.tagIds.includes(t.id)) set('tagIds', [...draft.tagIds, t.id]);
      setTagQuery('');
    } catch (e) {
      setNotice({ tone: 'error', text: errorMessage(e) });
    }
  }

  async function remove() {
    const live = article?.status === 'PUBLISHED' || article?.status === 'SCHEDULED';
    if (!article || !window.confirm(live ? 'Delete this story permanently? It disappears from the website at once (with its automatic Hindi version). This cannot be undone.' : 'Delete this story permanently? This cannot be undone.')) return;
    try {
      await api(`/articles/${article.id}`, { method: 'DELETE' });
      window.location.href = '/articles';
    } catch (e) {
      setNotice({ tone: 'error', text: errorMessage(e) });
    }
  }

  if (loadError) return <Notice>{loadError}</Notice>;
  if (!article || !draft) return <p className="text-[13px] text-ink-2">Loading story…</p>;

  const editable = article.permissions.canEdit;
  const lang = article.language;
  const cat = cats?.find((c) => c.id === draft.categoryId);
  const slugLocked = Boolean(article.firstPublishedAt);
  const counterpart = article.storyGroup?.articles.find((a) => a.id !== article.id);
  const other = lang === 'en' ? 'hi' : 'en';

  return (
    <div className="-mx-8 -my-8">
      {/* Sticky action bar */}
      <div className="sticky top-14 z-20 flex flex-wrap items-center gap-3 border-b border-border bg-paper/95 px-8 py-3">
        <Link href="/articles" className="text-[13px] text-ink-2 hover:text-ink">
          ← Articles
        </Link>
        <LangBadge lang={lang} />
        <StatusBadge status={article.status} />
        <span className="text-[12px] text-ink-2">
          v{article.version} · {article.wordCount} words · {dirty ? <span className="font-semibold text-warning">Unsaved changes</span> : `saved ${fmtDateTime(article.updatedAt)}`}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          {editable && (
            <Button size="sm" variant="secondary" onClick={() => void save()} disabled={!dirty || saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            title={dirty ? 'Save first — the preview shows the saved story' : 'Open the story as readers will see it'}
            onClick={async () => {
              try {
                const r = await api<{ url: string }>(`/articles/${id}/preview-link`, { method: 'POST' });
                window.open(r.url, '_blank', 'noopener');
              } catch (e) {
                setNotice({ tone: 'error', text: errorMessage(e) });
              }
            }}
          >
            Preview ↗
          </Button>
          {can('articles.create') && (
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                if (!window.confirm('Make a new draft copy of this story?')) return;
                try {
                  const copy = await api<{ id: string }>(`/articles/${id}/duplicate`, { method: 'POST' });
                  window.location.assign(`/articles/${copy.id}`);
                } catch (e) {
                  setNotice({ tone: 'error', text: errorMessage(e) });
                }
              }}
            >
              Duplicate
            </Button>
          )}
          {article.permissions.actions.map((a) => (
            <Button
              key={a.action}
              size="sm"
              variant={['reject', 'unpublish', 'archive'].includes(a.action) ? 'danger' : a.action === 'return' ? 'secondary' : 'primary'}
              onClick={() => {
                setPendingAction(a);
                setComment('');
                setScheduleAt('');
              }}
            >
              {a.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="px-8 pt-5">
        {conflict && (
          <Notice>
            Someone else saved this story after you opened it.{' '}
            <button className="font-semibold underline" onClick={() => void load()}>
              Reload their version
            </button>{' '}
            (copy any text you need first).
          </Notice>
        )}
        {notice && !conflict && <Notice tone={notice.tone}>{notice.text}</Notice>}
        {!editable && (
          <Notice tone="info">
            {article.status === 'SUBMITTED' || article.status === 'UNDER_REVIEW' ? 'This story is with the editors. ' : ''}You can read this story but not edit it in its current state.
          </Notice>
        )}

        {pendingAction && (
          <div role="dialog" aria-label={pendingAction.label} className="mb-5 border border-navy/40 bg-paper p-4">
            <p className="text-[14px] font-semibold">{pendingAction.label}</p>
            {pendingAction.action === 'publish' && (
              <div className="mt-3 max-w-md">
                <Field label="Publication date and time (optional)" name="publishAt" type="datetime-local" value={publishAt} onChange={(e) => setPublishAt(e.target.value)} />
                <p className="mt-1 text-[12px] text-ink-2">Leave empty to publish with today’s date and time. Choose an earlier date for older news you are adding now; a future date schedules the story instead.</p>
              </div>
            )}
            {pendingAction.action === 'schedule' && (
              <Field label="Publish at (your local time)" name="scheduleAt" type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} className="mt-3 max-w-xs" required />
            )}
            <TextArea
              label={pendingAction.commentRequired ? 'Comment for the author (required)' : 'Comment (optional)'}
              name="wf-comment"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              className="mt-3"
            />
            {['publish', 'schedule'].includes(pendingAction.action) && article.publishBlockers.length > 0 && (
              <p className="mt-2 text-[12.5px] text-danger">Resolve the publishing checklist first.</p>
            )}
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={() => void runAction()} disabled={(pendingAction.commentRequired && !comment.trim()) || (pendingAction.action === 'schedule' && !scheduleAt)}>
                Confirm
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPendingAction(null)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-8 px-8 pb-16 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* Main column */}
        <div lang={lang} className="min-w-0 space-y-4">
          <label className="block">
            <span className="sr-only">Headline</span>
            <textarea
              value={draft.headline}
              onChange={(e) => set('headline', e.target.value.replace(/\n/g, ' '))}
              readOnly={!editable}
              rows={2}
              maxLength={300}
              placeholder={lang === 'hi' ? 'शीर्षक' : 'Headline'}
              className={cx('w-full resize-none border-0 bg-transparent font-serif font-bold text-ink focus:outline-none', lang === 'hi' ? 'text-[34px] leading-[1.35]' : 'text-[36px] leading-[1.12]')}
            />
          </label>
          <label className="block">
            <span className="sr-only">Subheadline</span>
            <textarea
              value={draft.subheadline ?? ''}
              onChange={(e) => set('subheadline', e.target.value || null)}
              readOnly={!editable}
              rows={2}
              maxLength={400}
              placeholder={lang === 'hi' ? 'उप-शीर्षक' : 'Subheadline'}
              className="w-full resize-none border-0 bg-transparent font-serif text-[19px] italic leading-snug text-ink-2 focus:outline-none"
            />
          </label>
          {article.status !== 'PUBLISHED' && <SimilarStories headline={draft.headline} text={[draft.subheadline, draft.summary].filter(Boolean).join('\n')} language={lang} excludeId={article.id} />}
          <RichTextEditor key={editorKey} value={draft.body} onChange={(b) => set('body', b)} language={lang} editable={editable} embeds />
          <div>
            <TextArea
              label="Summary"
              hint="One or two sentences. Used on section pages, in search results and when shared. Required to publish."
              name="summary"
              value={draft.summary ?? ''}
              onChange={(e) => set('summary', e.target.value || null)}
              readOnly={!editable}
              maxLength={1000}
            />
          </div>
        </div>

        {/* Sidebar */}
        <aside className="space-y-0 self-start border-t-2 border-ink">
          {article.status === 'PUBLISHED' && can('articles.publish') && (
            <Panel title="Breaking-news alert" defaultOpen={false}>
              <AlertPanel articleId={article.id} language={article.language} headline={article.headline} />
            </Panel>
          )}
          <Panel title="Publishing checklist">
            {article.publishBlockers.length === 0 ? (
              <p className="text-[13px] text-success">Ready to publish.</p>
            ) : (
              <ul className="space-y-1.5">
                {article.publishBlockers.map((b) => (
                  <li key={b.code} className="flex gap-2 text-[12.5px] text-ink">
                    <span aria-hidden className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-brand-red" />
                    {b.message}
                  </li>
                ))}
              </ul>
            )}
            {dirty && <p className="text-[11.5px] text-ink-2">Checklist reflects the last saved version.</p>}
            <dl className="grid grid-cols-[90px_1fr] gap-y-1 text-[12.5px]">
              <dt className="text-ink-2">Author</dt>
              <dd>{article.author.displayName}</dd>
              <dt className="text-ink-2">Editor</dt>
              <dd>{article.editor?.displayName ?? '—'}</dd>
              {article.scheduledFor && (
                <>
                  <dt className="text-ink-2">Scheduled</dt>
                  <dd>{fmtDateTime(article.scheduledFor)}</dd>
                </>
              )}
              {article.publishedAt && (
                <>
                  <dt className="text-ink-2">Published</dt>
                  <dd>
                    {fmtDateTime(article.publishedAt)}
                    {article.status === 'PUBLISHED' && can('articles.publish') && newDate === null && (
                      <button type="button" onClick={() => setNewDate(toLocalInput(article.publishedAt!))} className="ml-2 text-navy underline">Change date</button>
                    )}
                  </dd>
                  {newDate !== null && (
                    <dd className="col-span-2 mt-1 space-y-2" data-testid="change-date">
                      <input type="datetime-local" aria-label="New publication date" value={newDate} max={toLocalInput(new Date().toISOString())} onChange={(e) => setNewDate(e.target.value)} className="h-9 w-full border border-border bg-paper px-2 text-[13px]" />
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          disabled={!newDate}
                          onClick={() =>
                            void api<Article>(`/articles/${article.id}/published-at`, { method: 'POST', body: JSON.stringify({ publishedAt: new Date(newDate).toISOString() }) })
                              .then((a) => {
                                accept(a, true);
                                setNewDate(null);
                                setNotice({ tone: 'success', text: 'Publication date changed. Readers now see the new date.' });
                              })
                              .catch((e) => setNotice({ tone: 'error', text: errorMessage(e) }))
                          }
                        >
                          Save date
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setNewDate(null)}>Cancel</Button>
                      </div>
                    </dd>
                  )}
                </>
              )}
            </dl>
          </Panel>

          <Panel title="Section & byline">
            <Select label="Section" name="categoryId" value={draft.categoryId} disabled={!editable} onChange={(e) => setDraft((d) => (d ? { ...d, categoryId: e.target.value, subcategoryId: null } : d))}>
              {cats?.map((c) => (
                <option key={c.id} value={c.id} disabled={!c.isActive}>
                  {c.name[lang] ?? c.name.en}
                </option>
              ))}
            </Select>
            {cat && cat.subcategories.length > 0 && (
              <Select label="Subsection" name="subcategoryId" value={draft.subcategoryId ?? ''} disabled={!editable} onChange={(e) => set('subcategoryId', e.target.value || null)}>
                <option value="">None</option>
                {cat.subcategories.filter((s) => s.isActive).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name[lang] ?? s.name.en}
                  </option>
                ))}
              </Select>
            )}
            <p className="text-[12.5px] text-ink-2" data-testid="auto-places">
              <span className="font-semibold text-ink">Also listed under State / City:</span>{' '}
              {article?.places?.length ? article.places.map((p) => `${p.kind === 'city' ? 'City' : 'State'} · ${p.name}`).join(', ') : 'none found yet'}
              <span className="block">Found automatically from the headline, summary and text (updated about a minute after each save).</span>
            </p>
            <label className="block text-[13px]" data-testid="incident-date-field">
              <span className="font-medium">Incident date</span>
              <span className="block text-[12px] text-ink-2">The day it happened. Shown on the story instead of the publishing date.</span>
              <input type="date" value={draft.incidentDate ?? ''} max={new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)} disabled={!editable} onChange={(e) => set('incidentDate', e.target.value || null)} className="mt-1 h-9 w-full border border-border bg-paper px-2" />
            </label>
            <Select label="Byline" name="reporterId" value={draft.reporterId ?? ''} disabled={!editable} onChange={(e) => set('reporterId', e.target.value || null)}>
              <option value="">No byline (staff)</option>
              {reporters?.map((r) => (
                <option key={r.id} value={r.id}>
                  {lang === 'hi' && r.displayNameHi ? `${r.displayNameHi} (${r.displayNameEn})` : r.displayNameEn}
                </option>
              ))}
            </Select>
          </Panel>

          <Panel title="Featured image">
            {article.featuredMedia && draft.featuredMediaId === article.featuredMediaId ? (
              <figure>
                {article.featuredMedia.urls.web && <img src={article.featuredMedia.urls.web} alt={(lang === 'hi' ? article.featuredMedia.altTextHi : article.featuredMedia.altTextEn) ?? ''} className="w-full border border-border" />}
                <figcaption className="mt-1 text-[11.5px] text-ink-2">
                  {article.featuredMedia.widthPx}×{article.featuredMedia.heightPx}px · prints well up to{' '}
                  {article.featuredMedia.printPpi && article.featuredMedia.printPpi.fullWidth >= 200 ? 'full page width' : `${Math.floor(((article.featuredMedia.widthPx ?? 0) / 200) * 25.4)} mm wide at 200 ppi`}
                </figcaption>
              </figure>
            ) : draft.featuredMediaId ? (
              <p className="text-[12.5px] text-ink-2">New image selected — save to preview.</p>
            ) : (
              <p className="text-[12.5px] text-ink-2">No featured image.</p>
            )}
            {editable && (
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setPickerOpen(true)}>
                  {draft.featuredMediaId ? 'Replace' : 'Choose image'}
                </Button>
                {draft.featuredMediaId && (
                  <Button size="sm" variant="ghost" onClick={() => set('featuredMediaId', null)}>
                    Remove
                  </Button>
                )}
              </div>
            )}
            {draft.featuredMediaId && (
              <>
                <Field label="Caption" name="featuredCaption" value={draft.featuredCaption ?? ''} onChange={(e) => set('featuredCaption', e.target.value || null)} readOnly={!editable} />
                <CaptionIdeas mediaId={draft.featuredMediaId} language={lang} disabled={!editable} onUse={(c) => set('featuredCaption', c)} />
                <Field label="Credit" name="featuredCredit" value={draft.featuredCredit ?? ''} onChange={(e) => set('featuredCredit', e.target.value || null)} readOnly={!editable} />
                {draft.featuredMediaId && <PhotoAltEditor mediaId={draft.featuredMediaId} editable={editable} />}
                {draft.featuredMediaId && (
                  <Link href={`/media?focus=${draft.featuredMediaId}`} target="_blank" rel="noopener" className="text-[12px] text-navy hover:underline">
                    Open this photo in the media library (new tab) ↗
                  </Link>
                )}
              </>
            )}
          </Panel>

          <Panel title={`More photos (${draft.photos.length})`} defaultOpen={draft.photos.length > 0}>
            <div data-testid="more-photos">
              <p className="mb-2 text-[12.5px] text-ink-2">Shown after the story in a row readers can scroll, each opening full size. Also offered for the newspaper page.</p>
              <ul className="space-y-2">
                {draft.photos.map((p, i) => {
                  const m = photoMedia[p.mediaId] ?? article.photos?.find((x) => x.mediaId === p.mediaId)?.media;
                  const move = (to: number) => set('photos', draft.photos.map((x, j) => (j === i ? draft.photos[to]! : j === to ? draft.photos[i]! : x)));
                  return (
                    <li key={p.mediaId} className="flex gap-2 border border-border p-1.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {m?.urls.thumb ? <img src={m.urls.thumb} alt={(lang === 'hi' ? m.altTextHi : m.altTextEn) ?? ''} className="h-14 w-20 shrink-0 object-cover" /> : <span className="h-14 w-20 shrink-0 bg-neutral-100" />}
                      <div className="min-w-0 flex-1">
                        <input aria-label={`Caption for photo ${i + 1}`} value={p.caption ?? ''} maxLength={300} disabled={!editable} placeholder="Caption (optional)" onChange={(e) => set('photos', draft.photos.map((x, j) => (j === i ? { ...x, caption: e.target.value || null } : x)))} className="h-8 w-full border border-border px-1.5 text-[13px]" lang={lang} />
                        {editable && (
                          <div className="mt-1 flex gap-1 text-[12px]">
                            <button type="button" disabled={i === 0} onClick={() => move(i - 1)} className="border border-border px-1.5 disabled:opacity-30" aria-label="Move up">↑</button>
                            <button type="button" disabled={i === draft.photos.length - 1} onClick={() => move(i + 1)} className="border border-border px-1.5 disabled:opacity-30" aria-label="Move down">↓</button>
                            <button type="button" onClick={() => set('photos', draft.photos.filter((_, j) => j !== i))} className="ml-auto text-danger underline">Remove</button>
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {editable && draft.photos.length < 20 && <Button size="sm" variant="secondary" className="mt-2" onClick={() => setPhotoPickerOpen(true)}>Add photo</Button>}
            </div>
          </Panel>

          <Panel title="Assistant" defaultOpen={false}>
            <AssistPanel
              articleId={article.id}
              language={lang}
              headline={draft.headline}
              body={draft.body}
              tagIds={draft.tagIds}
              categoryId={draft.categoryId}
              editable={editable}
              onAddTag={(t) => {
                setTagCache((c) => ({ ...c, [t.id]: { ...(c[t.id] ?? {}), id: t.id, name: t.name } as Tag }));
                set('tagIds', [...draft.tagIds, t.id]);
              }}
              onSetCategory={(cid) => setDraft((d) => (d ? { ...d, categoryId: cid, subcategoryId: null } : d))}
              onUseHeadline={(h) => set('headline', h)}
              summary={draft.summary}
              seoTitle={draft.seoTitle}
              seoDescription={draft.seoDescription}
              slug={article.slug}
              hasImage={Boolean(draft.featuredMediaId)}
              imageAlt={article.featuredMedia ? (lang === 'hi' ? article.featuredMedia.altTextHi : article.featuredMedia.altTextEn) : null}
              hasCounterpart={Boolean(article.storyGroup?.articles?.some((x: { language: string }) => x.language !== lang))}
              onUseSummary={(v) => set('summary', v)}
              onUseSeoTitle={(v) => set('seoTitle', v)}
              onUseSeoDescription={(v) => set('seoDescription', v)}
            />
          </Panel>

          <Panel title={article.aiExpansion?.status === 'PENDING_APPROVAL' ? 'Expand with AI — approval needed' : 'Expand with AI (verified sources only)'} defaultOpen={article.aiExpansion?.status === 'PENDING_APPROVAL'}>
            <ExpandPanel article={article} dirty={dirty} editable={editable} onChanged={(a) => accept(a as Article, true)} />
          </Panel>

          <Panel title="Tags">
            <ul className="flex flex-wrap gap-1.5">
              {draft.tagIds.map((tid) => (
                <li key={tid} className="inline-flex items-center gap-1 border border-border bg-warm px-2 py-0.5 text-[12.5px]" lang={lang}>
                  {tagCache[tid]?.name ?? '…'}
                  {editable && (
                    <button aria-label={`Remove tag ${tagCache[tid]?.name ?? ''}`} onClick={() => set('tagIds', draft.tagIds.filter((x) => x !== tid))} className="text-ink-2 hover:text-danger">
                      ×
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {editable && (
              <div lang={lang}>
                <input
                  aria-label="Add tag"
                  value={tagQuery}
                  onChange={(e) => setTagQuery(e.target.value)}
                  placeholder={lang === 'hi' ? 'टैग जोड़ें…' : 'Add tag…'}
                  className="h-9 w-full rounded-sm border border-border bg-paper px-3 text-sm focus:border-navy focus:outline-none"
                />
                {tagQuery.trim() && (
                  <ul className="mt-1 border border-border bg-paper text-[13px]">
                    {tagResults?.items.filter((t) => !draft.tagIds.includes(t.id)).map((t) => (
                      <li key={t.id}>
                        <button
                          className="w-full px-3 py-1.5 text-left hover:bg-neutral-50"
                          onClick={() => {
                            setTagCache((c) => ({ ...c, [t.id]: t }));
                            set('tagIds', [...draft.tagIds, t.id]);
                            setTagQuery('');
                          }}
                        >
                          {t.name}
                        </button>
                      </li>
                    ))}
                    {can('tags.create') && !tagResults?.items.some((t) => t.name.toLowerCase() === tagQuery.trim().toLowerCase()) && (
                      <li>
                        <button className="w-full px-3 py-1.5 text-left text-navy hover:bg-neutral-50" onClick={() => void createTag()}>
                          Create “{tagQuery.trim()}”
                        </button>
                      </li>
                    )}
                  </ul>
                )}
              </div>
            )}
          </Panel>

          <Panel title="Search & sharing" defaultOpen={false}>
            <div>
              <Field
                label="URL slug"
                name="slug"
                value={draft.slug}
                onChange={(e) => set('slug', e.target.value)}
                readOnly={!editable || slugLocked}
                hint={slugLocked ? 'Locked: this story has been published at this address.' : undefined}
              />
              {editable && !slugLocked && (
                <button className="mt-1 text-[12px] text-navy hover:underline" onClick={() => set('slug', slugify(draft.headline))}>
                  Generate from headline
                </button>
              )}
            </div>
            <div>
              <div className="flex justify-between">
                <span className="text-[13px] font-medium">SEO title</span>
                <Counter value={draft.seoTitle} max={120} ideal={60} />
              </div>
              <input
                aria-label="SEO title"
                value={draft.seoTitle ?? ''}
                onChange={(e) => set('seoTitle', e.target.value || null)}
                readOnly={!editable}
                placeholder={draft.headline}
                className="mt-1.5 h-10 w-full rounded-sm border border-border bg-paper px-3 text-sm focus:border-navy focus:outline-none"
              />
            </div>
            <div>
              <div className="flex justify-between">
                <span className="text-[13px] font-medium">SEO description</span>
                <Counter value={draft.seoDescription} max={320} ideal={160} />
              </div>
              <textarea
                aria-label="SEO description"
                value={draft.seoDescription ?? ''}
                onChange={(e) => set('seoDescription', e.target.value || null)}
                readOnly={!editable}
                placeholder={draft.summary ?? ''}
                className="mt-1.5 min-h-20 w-full rounded-sm border border-border bg-paper px-3 py-2 text-sm focus:border-navy focus:outline-none"
              />
            </div>
          </Panel>

          <Panel title="Labels" defaultOpen={false}>
            {(
              [
                ['isBreaking', 'Breaking news'],
                ['isFeatured', 'Featured on the homepage'],
                ['isSponsored', 'Sponsored content'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" checked={draft[k]} disabled={!editable} onChange={(e) => set(k, e.target.checked)} /> {label}
              </label>
            ))}
            {draft.isSponsored && (
              <Field label="Sponsor label (shown to readers)" name="sponsorLabel" value={draft.sponsorLabel ?? ''} onChange={(e) => set('sponsorLabel', e.target.value || null)} readOnly={!editable} hint="Sponsored content must be clearly identified." />
            )}
          </Panel>

          <Panel title="Editorial notes (internal)" defaultOpen={false}>
            <textarea
              aria-label="Editorial notes"
              value={draft.editorialNotes ?? ''}
              onChange={(e) => set('editorialNotes', e.target.value || null)}
              readOnly={!editable}
              placeholder="Sources, verification steps, legal notes. Never published."
              className="min-h-24 w-full rounded-sm border border-border bg-warm px-3 py-2 text-[13px] focus:border-navy focus:outline-none"
            />
          </Panel>

          <Panel title="Language versions" defaultOpen={false}>
            {counterpart ? (
              <Link href={`/articles/${counterpart.id}`} className="block text-[13px] hover:underline" lang={counterpart.language}>
                <LangBadge lang={counterpart.language} /> {counterpart.headline} <StatusBadge status={counterpart.status} />
              </Link>
            ) : (
              <>
                <p className="text-[12.5px] text-ink-2">No {other === 'hi' ? 'Hindi' : 'English'} version yet. It is written separately — nothing is translated automatically.</p>
                {can('articles.create') && (
                  <Link href={`/articles/new?counterpartOf=${article.id}&language=${other}`} className="text-[12.5px] text-navy hover:underline">
                    Start the {other === 'hi' ? 'Hindi' : 'English'} version →
                  </Link>
                )}
              </>
            )}
          </Panel>

          {(article.status === 'PUBLISHED' || article.corrections.length > 0) && (
            <Panel title={`Corrections (${article.corrections.length})`} defaultOpen={article.corrections.length > 0}>
              {article.corrections.map((c) => (
                <div key={c.id} className="border-l-2 border-brand-red pl-3 text-[12.5px]">
                  <p className="font-semibold">
                    {c.kind.replace(/_/g, ' ').toLowerCase()} · {fmtDateTime(c.createdAt)}
                  </p>
                  <p>{c.note}</p>
                </div>
              ))}
              {article.permissions.canCorrect && <CorrectionForm onSubmit={addCorrection} />}
            </Panel>
          )}

          <Panel title="History" defaultOpen={false}>
            <ol className="space-y-2">
              {history?.map((h) => (
                <li key={h.id} className="text-[12.5px]">
                  <p>
                    <span className="font-medium">{h.actor}</span> → <StatusBadge status={h.toStatus} />
                  </p>
                  {h.comment && <p className="mt-0.5 text-ink-2">“{h.comment}”</p>}
                  <p className="text-[11px] text-ink-2">{fmtDateTime(h.createdAt)}</p>
                </li>
              ))}
            </ol>
          </Panel>

          <Panel title={`Versions (${article.versionCount})`} defaultOpen={false}>
            <ol className="space-y-1.5">
              {versions?.map((v) => (
                <li key={v.version} className="flex items-start justify-between gap-2 text-[12.5px]">
                  <div>
                    <p>
                      <span className="font-semibold">v{v.version}</span> · {v.createdBy}
                    </p>
                    <p className="text-ink-2">{v.changeSummary}</p>
                    <p className="text-[11px] text-ink-2">{fmtDateTime(v.createdAt)}</p>
                  </div>
                  <span className="flex shrink-0 flex-col items-end gap-0.5">
                    {v.version !== article.version && (
                      <button onClick={() => void compare(v.version, article.version)} className="text-[12px] text-navy hover:underline">
                        Compare with current
                      </button>
                    )}
                    {editable && v.version !== article.version && (
                      <button onClick={() => void restore(v.version)} className="text-[12px] text-navy hover:underline">
                        Restore
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          </Panel>

          {diff && <CompareView diff={diff} onClose={() => setDiff(null)} lang={article.language} />}
          {article.permissions.canDelete && (
            <div className="pt-4">
              <Button size="sm" variant="danger" onClick={() => void remove()}>
                {['DRAFT', 'REJECTED'].includes(article.status) ? 'Delete draft' : 'Delete story'}
              </Button>
            </div>
          )}
          {article.isSponsored && <Badge tone="gold">Sponsored</Badge>}
        </aside>
      </div>

      <MediaPicker
        open={photoPickerOpen}
        onClose={() => setPhotoPickerOpen(false)}
        onPick={(m) => {
          setPhotoPickerOpen(false);
          setPhotoMedia((c) => ({ ...c, [m.id]: m }));
          setDraft((d) => (d && !d.photos.some((x) => x.mediaId === m.id) ? { ...d, photos: [...d.photos, { mediaId: m.id, caption: (lang === 'hi' ? m.captionHi : m.captionEn) ?? null }] } : d));
        }}
      />
      <MediaPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(m) => {
          setPickerOpen(false);
          setDraft((d) => (d ? { ...d, featuredMediaId: m.id, featuredCaption: d.featuredCaption ?? (lang === 'hi' ? m.captionHi : m.captionEn), featuredCredit: d.featuredCredit ?? m.credit } : d));
        }}
      />
    </div>
  );
}

function CorrectionForm({ onSubmit }: { onSubmit: (kind: string, note: string) => Promise<void> }) {
  const [kind, setKind] = useState('CORRECTION');
  const [note, setNote] = useState('');
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <Select label="Add" name="correction-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
        <option value="CORRECTION">Correction</option>
        <option value="CLARIFICATION">Clarification</option>
        <option value="UPDATE">Update</option>
        <option value="RIGHT_OF_REPLY">Right of reply</option>
      </Select>
      <TextArea label="Note shown to readers" name="correction-note" value={note} onChange={(e) => setNote(e.target.value)} />
      <Button
        size="sm"
        disabled={note.trim().length < 10}
        onClick={async () => {
          await onSubmit(kind, note.trim());
          setNote('');
        }}
      >
        Publish note
      </Button>
    </div>
  );
}

interface Diff {
  from: { version: number; at: string; summary: string | null };
  to: { version: number; at: string; summary: string | null };
  headline: { from: string | null; to: string | null; changed: boolean };
  subheadline: { from: string | null; to: string | null; changed: boolean };
  summary: { from: string | null; to: string | null; changed: boolean };
  body: { op: 'same' | 'added' | 'removed'; text: string }[];
}
/** Side-by-side style comparison of two versions: removed text in red, added text in green. */
function CompareView({ diff, onClose, lang }: { diff: Diff; onClose: () => void; lang: string }) {
  const changed = diff.body.filter((b) => b.op !== 'same').length;
  const field = (label: string, f: Diff['headline']) =>
    f.changed ? (
      <div className="mb-3">
        <p className="text-[11.5px] font-semibold uppercase tracking-wider text-ink-2">{label}</p>
        {f.from && <p className="bg-danger-tint px-2 py-1 line-through decoration-danger/60">{f.from}</p>}
        {f.to && <p className="bg-success-tint px-2 py-1">{f.to}</p>}
      </div>
    ) : null;
  return (
    <div role="dialog" aria-label="Compare versions" className="fixed inset-0 z-50 flex justify-end bg-shade/40" onClick={onClose}>
      <div className="h-full w-full max-w-[760px] overflow-y-auto bg-paper p-6 shadow-xl" onClick={(e) => e.stopPropagation()} data-testid="compare-view" lang={lang}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="font-serif text-[22px] font-bold">Version {diff.from.version} → version {diff.to.version}</h2>
            <p className="text-[12.5px] text-ink-2">{changed} paragraph change{changed === 1 ? '' : 's'} · {diff.to.summary ?? ''}</p>
          </div>
          <button onClick={onClose} className="text-[13px] text-navy hover:underline">Close</button>
        </div>
        {field('Headline', diff.headline)}
        {field('Sub-headline', diff.subheadline)}
        {field('Summary', diff.summary)}
        <p className="mb-1 text-[11.5px] font-semibold uppercase tracking-wider text-ink-2">Story</p>
        <div className="space-y-2 font-serif text-[15.5px] leading-relaxed">
          {diff.body.map((b, i) => (
            <p key={i} className={b.op === 'added' ? 'border-l-4 border-success bg-success-tint px-3 py-1' : b.op === 'removed' ? 'border-l-4 border-danger bg-danger-tint px-3 py-1 line-through decoration-danger/50' : 'px-3 py-1 text-ink-2'}>
              {b.op === 'added' ? '+ ' : b.op === 'removed' ? '− ' : ''}
              {b.text}
            </p>
          ))}
          {diff.body.length === 0 && <p className="text-ink-2">No story text in either version.</p>}
        </div>
      </div>
    </div>
  );
}
