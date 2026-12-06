'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Button } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, useApi } from '@/lib/use-api';

interface Settings { autoHindi?: { enabled: boolean }; engines: { INDICTRANS2: { enabled: boolean; endpoint: string } } }
interface Engines { INDICTRANS2: { enabled: boolean; reachable: boolean; licence: string } }

/**
 * Super Admin: the website is in English and Hindi. Every English story gets an automatic Hindi
 * version, translated by the free IndicTrans2 engine running on our own server.
 */
export default function LanguagesPage() {
  const { can } = useAuth();
  const manage = can('languages.manage');
  const { data: settings, reload: reloadSettings } = useApi<Settings>('/translation/settings');
  const { data: engines, reload: reloadEngines } = useApi<Engines>('/translation/engines');
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      await Promise.all([reloadSettings(), reloadEngines()]);
      setMsg({ tone: 'success', text: ok });
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  };
  async function saveEngine(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await run(() => api('/translation/settings', { method: 'PUT', body: JSON.stringify({ engines: { INDICTRANS2: { enabled: f.get('itOn') === 'on', endpoint: String(f.get('itUrl')) } } }) }), 'Translation engine saved.');
  }
  const it = engines?.INDICTRANS2;
  const status = !it?.enabled ? <Badge tone="neutral">Off</Badge> : it.reachable ? <Badge tone="success">Connected</Badge> : <Badge tone="red">Not reachable</Badge>;

  return (
    <>
      <PageHeader kicker="Platform" title="Hindi translation" description="The website is in English and Hindi. Every English story gets a Hindi version automatically, translated by a free engine running on our own server (no paid service)." />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {!manage && <Notice tone="info">Only a Super Admin can change these settings.</Notice>}

      {settings && (
        <div className="mb-8 max-w-3xl border border-border bg-paper p-4 text-[13.5px]" data-testid="auto-mode">
          <label className="flex items-start gap-2" data-testid="auto-hindi">
            <input type="checkbox" checked={settings.autoHindi?.enabled !== false} disabled={!manage} onChange={(e) => void run(() => api('/translation/settings', { method: 'PUT', body: JSON.stringify({ autoHindi: { enabled: e.target.checked } }) }), e.target.checked ? 'Automatic Hindi versions on.' : 'Automatic Hindi versions off.')} className="mt-0.5" />
            <span>
              <strong>Automatic Hindi version of every English story</strong> — when an English story is published, its Hindi version is translated and published on the Hindi site within about a minute, linked to the English story (“Read in Hindi”). It updates itself when the English story changes, unless an editor has edited the Hindi version. Readers see that it was machine-translated until an editor edits it.
            </span>
          </label>
        </div>
      )}

      {settings && (
        <form onSubmit={saveEngine} className="max-w-3xl space-y-2 border border-border bg-paper p-4 text-[13px]" data-testid="engines">
          <h2 className="mb-1 text-[12px] font-semibold uppercase tracking-wider">Translation engine: IndicTrans2 (AI4Bharat) {status}</h2>
          <label className="flex items-center gap-2"><input type="checkbox" name="itOn" defaultChecked={settings.engines.INDICTRANS2.enabled} disabled={!manage} /> On</label>
          <input name="itUrl" defaultValue={settings.engines.INDICTRANS2.endpoint} disabled={!manage} aria-label="IndicTrans2 server address" className="h-9 w-full border border-border px-2 text-[13px]" />
          <p className="text-[12px] text-ink-2">Runs on this server as the <code>translation</code> service. Licence: {it?.licence ?? 'MIT'}.</p>
          {manage && <Button className="mt-2" size="sm" type="submit">Save</Button>}
        </form>
      )}
    </>
  );
}
