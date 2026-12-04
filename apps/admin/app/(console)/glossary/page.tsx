'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Button, Field } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, useApi } from '@/lib/use-api';

interface Term { id: string; term: string; doNotTranslate: boolean; translations: Record<string, string>; note: string | null }
interface Pair { target: string; enabled: boolean; verified: boolean }
interface Lang { code: string; name: string; nativeName: string; direction: string }

/**
 * Names, organisations, departments and legal terms the translations must keep exactly or render
 * a fixed way. Every machine translation is checked against this list and the reviewer is warned.
 */
export default function GlossaryPage() {
  const { can } = useAuth();
  const edit = can('translations.review');
  const { data, reload } = useApi<Term[]>('/translation/glossary');
  const { data: pairs } = useApi<Pair[]>('/translation/pairs');
  const { data: langs } = useApi<Lang[]>('/translation/languages');
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const targets = [...new Set((pairs ?? []).map((p) => p.target))];
  const L = (c: string) => langs?.find((l) => l.code === c);
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const translations = Object.fromEntries(targets.map((t) => [t, String(f.get(`t-${t}`) ?? '').trim()]).filter(([, v]) => v));
    try {
      await api('/translation/glossary', { method: 'POST', body: JSON.stringify({ term: f.get('term'), doNotTranslate: f.get('dnt') === 'on', translations, note: f.get('note') || null }) });
      form.reset();
      setMsg({ tone: 'success', text: 'Term added. New translations are checked against it.' });
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }
  return (
    <>
      <PageHeader kicker="Editorial" title="Translation glossary" description="Names, organisations, government departments and legal terms. Mark names that must never be translated, or give the agreed word in each language. Reviewers are warned when a translation does not use them." />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {edit && (
        <form onSubmit={add} className="mb-6 grid max-w-3xl gap-3 border border-border bg-warm p-4 text-[13px] md:grid-cols-2" data-testid="glossary-form">
          <Field label="Term (as written in the original)" name="term" required minLength={2} />
          <Field label="Note (optional)" name="note" />
          <label className="flex items-center gap-2 md:col-span-2"><input type="checkbox" name="dnt" /> Never translate (keep exactly as written — e.g. a person’s or company’s name)</label>
          {targets.map((t) => <Field key={t} label={`In ${L(t)?.name ?? t}`} name={`t-${t}`} lang={t} dir={L(t)?.direction as 'ltr' | 'rtl' | undefined} />)}
          <div className="md:col-span-2"><Button size="sm" type="submit">Add term</Button></div>
        </form>
      )}
      <table className="w-full border-collapse bg-paper" data-testid="glossary">
        <thead><tr><th className={th}>Term</th><th className={th}>Rule</th><th className={th}>Note</th><th className={th}></th></tr></thead>
        <tbody>
          {data?.map((g) => (
            <tr key={g.id}>
              <td className={td}><strong>{g.term}</strong></td>
              <td className={td}>{g.doNotTranslate ? <Badge tone="navy">Never translate</Badge> : Object.entries(g.translations).map(([k, v]) => <span key={k} className="mr-3 inline-block"><span className="text-ink-2">{L(k)?.name ?? k}:</span> <span lang={k} dir={L(k)?.direction}>{v}</span></span>)}</td>
              <td className={td}>{g.note}</td>
              <td className={td}>{edit && <Button size="sm" variant="ghost" onClick={async () => { if (!window.confirm(`Remove “${g.term}”?`)) return; await api(`/translation/glossary/${g.id}`, { method: 'DELETE' }); await reload(); }}>Remove</Button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && !data.length && <p className="py-6 text-center text-[13px] text-ink-2">No terms yet.</p>}
    </>
  );
}
