'use client';

import { useState, type FormEvent } from 'react';
import { Button, Field } from '@trieagle/ui';
import { Notice } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';

const NETWORKS = [
  { key: 'facebook', label: 'Facebook page', placeholder: 'https://www.facebook.com/trieagletimes' },
  { key: 'x', label: 'X (Twitter)', placeholder: 'https://x.com/trieagletimes' },
  { key: 'instagram', label: 'Instagram', placeholder: 'https://www.instagram.com/trieagletimes' },
  { key: 'youtube', label: 'YouTube channel', placeholder: 'https://www.youtube.com/@trieagletimes' },
  { key: 'whatsapp', label: 'WhatsApp channel', placeholder: 'https://whatsapp.com/channel/…' },
  { key: 'linkedin', label: 'LinkedIn page', placeholder: 'https://www.linkedin.com/company/trieagletimes' },
  { key: 'telegram', label: 'Telegram channel', placeholder: 'https://t.me/trieagletimes' },
  { key: 'threads', label: 'Threads', placeholder: 'https://www.threads.net/@trieagletimes' },
] as const;

/** Official social media pages, shown as icons in the website footer. Empty fields are not shown. */
export function SocialSettings({ canEdit }: { canEdit: boolean }) {
  const { data, reload } = useApi<Record<string, string>>('/settings/social');
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  if (!data) return null;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = Object.fromEntries(NETWORKS.map((n) => [n.key, String(f.get(n.key) ?? '').trim() || null]));
    try {
      await api('/settings/social', { method: 'PUT', body: JSON.stringify(body) });
      await reload();
      setMsg({ tone: 'success', text: 'Saved. The links appear in the website footer within a minute.' });
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }
  return (
    <section className="mt-10 max-w-3xl border-t-2 border-ink pt-5" aria-labelledby="social-h" data-testid="social-settings">
      <h2 id="social-h" className="font-serif text-[22px] font-bold">Social media links</h2>
      <p className="mt-2 text-[14px] text-ink-2">Your official pages, shown as icons in the website footer. Paste the full link (starting with https://). Leave a box empty to hide that network.</p>
      <form onSubmit={save} className="mt-4 grid gap-3 md:grid-cols-2">
        {NETWORKS.map((n) => (
          <Field key={n.key} label={n.label} name={n.key} type="url" defaultValue={data[n.key] ?? ''} placeholder={n.placeholder} disabled={!canEdit} />
        ))}
        <div className="md:col-span-2">
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          {canEdit && <Button type="submit" className="mt-2">Save social links</Button>}
        </div>
      </form>
    </section>
  );
}
