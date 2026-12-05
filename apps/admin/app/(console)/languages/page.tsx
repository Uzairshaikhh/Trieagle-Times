'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, Select, TextArea, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';

interface Lang { code: string; name: string; nativeName: string; script: string; direction: string; indicCode: string | null; group: string; websiteEnabled: boolean }
interface Pair { id: string; source: string; target: string; engine: string; enabled: boolean; verified: boolean; verifiedAt: string | null; lastTestAt: string | null; lastTestOk: boolean | null; sampleSource: string | null; sampleOutput: string | null; testError: string | null; notes: string | null }
interface Settings { auto?: { enabled: boolean }; autoHindi?: { enabled: boolean }; engines: { INDICTRANS2: { enabled: boolean; endpoint: string }; LIBRETRANSLATE: { enabled: boolean; endpoint: string; licence: { name: string; note: string; recordedBy: string; recordedAt: string } | null }; OLLAMA: { enabled: boolean; model: string } }; review: { secondPersonForSensitive: boolean } }
interface Engines { INDICTRANS2: { enabled: boolean; reachable: boolean; licence: string }; LIBRETRANSLATE: { enabled: boolean; reachable: boolean; languages: string[]; licence: string }; OLLAMA: { enabled: boolean; reachable: boolean; model: string; installed: string[]; licence: string } }
const ENGINE_LABEL: Record<string, string> = { INDICTRANS2: 'IndicTrans2 (AI4Bharat)', LIBRETRANSLATE: 'LibreTranslate', OLLAMA: 'Local LLM (Ollama)' };

/**
 * Super Admin: website languages and the free, self-hosted translation engines. A language
 * appears on the website only after a translation pair into it was tested and verified by a
 * person who reads the language. The e-paper is not affected: it stays English and Hindi only.
 */
export default function LanguagesPage() {
  const { can } = useAuth();
  const manage = can('languages.manage');
  const { data: langs, reload: reloadLangs } = useApi<Lang[]>('/translation/languages');
  const { data: pairs, reload: reloadPairs } = useApi<Pair[]>('/translation/pairs');
  const { data: settings, reload: reloadSettings } = useApi<Settings>('/translation/settings');
  const { data: engines, reload: reloadEngines } = useApi<Engines>('/translation/engines');
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const [testText, setTestText] = useState<Record<string, string>>({});
  const [verifyNote, setVerifyNote] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<Record<string, boolean>>({});
  const name = (c: string) => langs?.find((l) => l.code === c)?.name ?? c;
  const run = async (fn: () => Promise<unknown>, ok: string | ((r: unknown) => string)) => {
    setMsg(null);
    try {
      const r = await fn();
      await Promise.all([reloadLangs(), reloadPairs(), reloadSettings(), reloadEngines()]);
      setMsg({ tone: 'success', text: typeof ok === 'function' ? ok(r) : ok });
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  };
  async function saveEngines(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await run(() => api('/translation/settings', { method: 'PUT', body: JSON.stringify({ engines: { INDICTRANS2: { enabled: f.get('itOn') === 'on', endpoint: String(f.get('itUrl')) }, LIBRETRANSLATE: { enabled: f.get('ltOn') === 'on', endpoint: String(f.get('ltUrl')) }, OLLAMA: { enabled: f.get('olOn') === 'on', model: String(f.get('olModel')) } }, review: { secondPersonForSensitive: f.get('second') === 'on' } }) }), 'Translation settings saved.');
  }
  const pairOk = (p: Pair) => p.enabled && p.verified;
  const status = (k: keyof Engines) => {
    const e = engines?.[k];
    if (!e?.enabled) return <Badge tone="neutral">Off</Badge>;
    return e.reachable ? <Badge tone="success">Connected</Badge> : <Badge tone="red">Not reachable</Badge>;
  };
  const box = 'h-9 border border-border px-2 text-[13px]';

  return (
    <>
      <PageHeader kicker="Platform" title="Languages & translation" description="Free, self-hosted translation for the website (no paid AI or translation API). A language goes live on the website only after a pair into it is tested and verified by someone who reads it. The e-paper is not affected: it is made in English and Hindi only." />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {!manage && <Notice tone="info">Only a Super Admin can change these settings.</Notice>}

      {settings && (
        <form onSubmit={saveEngines} className="mb-10 border border-border bg-paper p-4" data-testid="engines">
          <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-wider">Translation engines (servers you run)</h2>
          <div className="grid gap-4 lg:grid-cols-3">
            <fieldset className="space-y-2 text-[13px]">
              <legend className="mb-1 font-semibold">{ENGINE_LABEL.INDICTRANS2} {status('INDICTRANS2')}</legend>
              <label className="flex items-center gap-2"><input type="checkbox" name="itOn" defaultChecked={settings.engines.INDICTRANS2.enabled} disabled={!manage} /> On</label>
              <input name="itUrl" defaultValue={settings.engines.INDICTRANS2.endpoint} disabled={!manage} aria-label="IndicTrans2 server address" className={`${box} w-full`} />
              <p className="text-[12px] text-ink-2">English ↔ 22 Indian languages and Indian ↔ Indian. Licence: {engines?.INDICTRANS2.licence ?? 'MIT'}. Install: infrastructure/translation-server.</p>
            </fieldset>
            <fieldset className="space-y-2 text-[13px]">
              <legend className="mb-1 font-semibold">{ENGINE_LABEL.OLLAMA} {status('OLLAMA')}</legend>
              <label className="flex items-center gap-2"><input type="checkbox" name="olOn" defaultChecked={settings.engines.OLLAMA.enabled} disabled={!manage} /> On</label>
              <input name="olModel" defaultValue={settings.engines.OLLAMA.model} disabled={!manage} aria-label="Ollama model" className={`${box} w-full`} />
              <p className="text-[12px] text-ink-2">For international languages (French, Arabic, Chinese…). Uses the Ollama server set in Settings → AI assistance. {engines?.OLLAMA.licence}. Qwen2.5 3B and smaller are not for commercial use.</p>
            </fieldset>
            <fieldset className="space-y-2 text-[13px]">
              <legend className="mb-1 font-semibold">{ENGINE_LABEL.LIBRETRANSLATE} {status('LIBRETRANSLATE')}</legend>
              <label className="flex items-center gap-2"><input type="checkbox" name="ltOn" defaultChecked={settings.engines.LIBRETRANSLATE.enabled} disabled={!manage} /> On</label>
              <input name="ltUrl" defaultValue={settings.engines.LIBRETRANSLATE.endpoint} disabled={!manage} aria-label="LibreTranslate server address" className={`${box} w-full`} />
              <p className="text-[12px] text-ink-2">Model licence: <strong>{engines?.LIBRETRANSLATE.licence}</strong>. Argos model packages do not state a licence in their index; read the licence inside each package before recording it below.</p>
            </fieldset>
          </div>
          <label className="mt-4 flex items-center gap-2 text-[13px]"><input type="checkbox" name="second" defaultChecked={settings.review.secondPersonForSensitive} disabled={!manage} /> Legal, political, investigative and breaking stories need a second person to approve the translation (recommended)</label>
          {manage && <Button className="mt-3" type="submit">Save engines</Button>}
        </form>
      )}

      {manage && settings && (
        <form
          className="mb-10 grid max-w-3xl gap-2 border border-border bg-warm p-4 text-[13px]"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void run(() => api('/translation/libretranslate-licence', { method: 'POST', body: JSON.stringify({ name: f.get('name'), note: f.get('note') }) }), 'Licence recorded.');
          }}
        >
          <p className="font-semibold">Record the licence of the LibreTranslate/Argos models you installed</p>
          <Field label="Licence name (e.g. MIT, CC0-1.0, CC-BY-4.0)" name="name" required minLength={2} />
          <TextArea label="Which model packages, and where you read the licence" name="note" required minLength={5} rows={2} />
          <Button size="sm" type="submit" variant="secondary">Record licence</Button>
        </form>
      )}

      <h2 className="mb-2 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">Translation pairs</h2>
      <p className="mb-3 text-[13px] text-ink-2">A pair is used only after: 1) a test translation succeeds, 2) someone who reads the target language confirms the sample is correct. Pairs an engine cannot handle are refused.</p>
      {manage && langs && (
        <form
          className="mb-4 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void run(() => api('/translation/pairs', { method: 'POST', body: JSON.stringify({ source: f.get('source'), target: f.get('target'), engine: f.get('engine') }) }), 'Pair added. Test it next.');
          }}
        >
          <Select label="From" name="source" defaultValue="en">{langs.filter((l) => ['en', 'hi'].includes(l.code)).map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</Select>
          <Select label="Into" name="target" defaultValue="mr">{langs.map((l) => <option key={l.code} value={l.code}>{l.name} — {l.nativeName}</option>)}</Select>
          <Select label="Engine" name="engine" defaultValue="INDICTRANS2">{Object.entries(ENGINE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          <Button size="sm" type="submit">Add pair</Button>
        </form>
      )}
      <table className="mb-10 w-full border-collapse bg-paper" data-testid="pairs">
        <thead><tr><th className={th}>Pair</th><th className={th}>Engine</th><th className={th}>Test</th><th className={th}>Status</th><th className={th}></th></tr></thead>
        <tbody>
          {pairs?.map((p) => (
            <tr key={p.id}>
              <td className={td}><strong>{name(p.source)} → {name(p.target)}</strong></td>
              <td className={td}>{ENGINE_LABEL[p.engine] ?? p.engine}</td>
              <td className={cx(td, 'max-w-md')}>
                {p.lastTestAt ? (p.lastTestOk ? (
                  <div className="text-[12.5px]"><p className="text-ink-2">{p.sampleSource}</p><p className="mt-1 font-medium" dir="auto">{p.sampleOutput}</p></div>
                ) : <p className="text-[12.5px] text-danger">{p.testError}</p>) : <span className="text-ink-2">Not tested</span>}
                {manage && (
                  <div className="mt-2 flex gap-1">
                    <input value={testText[p.id] ?? ''} onChange={(e) => setTestText({ ...testText, [p.id]: e.target.value })} placeholder="Your own test sentence (optional)" className={`${box} flex-1`} aria-label="Test sentence" />
                    <Button size="sm" variant="secondary" onClick={() => void run(() => api<Pair>(`/translation/pairs/${p.id}/test`, { method: 'POST', body: JSON.stringify({ text: testText[p.id] || undefined }) }), (r) => ((r as Pair).lastTestOk ? 'Test translation done. Check it, then verify.' : 'Test failed — see the reason.'))}>Test</Button>
                  </div>
                )}
              </td>
              <td className={td}>{pairOk(p) ? <Badge tone="success">In use</Badge> : p.verified ? <Badge tone="neutral">Verified, off</Badge> : <Badge tone="gold">Not verified</Badge>}{p.verifiedAt && <span className="block text-[11.5px] text-ink-2">verified {fmtDateTime(p.verifiedAt)}</span>}</td>
              <td className={td}>
                {manage && !p.verified && p.lastTestOk && (
                  <div className="space-y-1 text-[12.5px]">
                    <label className="flex items-start gap-1.5"><input type="checkbox" checked={Boolean(confirm[p.id])} onChange={(e) => setConfirm({ ...confirm, [p.id]: e.target.checked })} /> I read {name(p.target)} and the test output is a correct translation</label>
                    <input value={verifyNote[p.id] ?? ''} onChange={(e) => setVerifyNote({ ...verifyNote, [p.id]: e.target.value })} placeholder="Notes (who checked, what)" className={`${box} w-full`} />
                    <Button size="sm" disabled={!confirm[p.id]} onClick={() => void run(() => api(`/translation/pairs/${p.id}/verify`, { method: 'POST', body: JSON.stringify({ confirmed: true, notes: verifyNote[p.id] || undefined }) }), 'Pair verified and switched on.')}>Verify</Button>
                  </div>
                )}
                {manage && p.verified && <Button size="sm" variant="ghost" onClick={() => void run(() => api(`/translation/pairs/${p.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !p.enabled }) }), p.enabled ? 'Pair switched off.' : 'Pair switched on.')}>{p.enabled ? 'Switch off' : 'Switch on'}</Button>}
                {manage && <Button size="sm" variant="ghost" onClick={() => window.confirm('Delete this pair?') && void run(() => api(`/translation/pairs/${p.id}`, { method: 'DELETE' }), 'Pair deleted.')}>Delete</Button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {pairs && !pairs.length && <p className="-mt-8 mb-10 text-[13px] text-ink-2">No pairs yet.</p>}

      <h2 className="mb-2 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">Website languages</h2>
      {settings && (
        <div className="mb-4 space-y-3 border border-border bg-paper p-4 text-[13.5px]" data-testid="auto-mode">
          <label className="flex items-start gap-2" data-testid="auto-hindi">
            <input type="checkbox" checked={settings.autoHindi?.enabled !== false} disabled={!manage} onChange={(e) => void run(() => api('/translation/settings', { method: 'PUT', body: JSON.stringify({ autoHindi: { enabled: e.target.checked } }) }), e.target.checked ? 'Automatic Hindi versions on.' : 'Automatic Hindi versions off.')} className="mt-0.5" />
            <span>
              <strong>Automatic Hindi version of every English story</strong> — when an English story is published, its Hindi version is translated and published on the Hindi site within about a minute, linked to the English story (“Read in Hindi”). It updates itself when the English story changes, unless an editor has edited the Hindi version. Readers see that it was machine-translated until an editor edits it.
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={Boolean(settings.auto?.enabled)} disabled={!manage} onChange={(e) => void run(() => api('/translation/settings', { method: 'PUT', body: JSON.stringify({ auto: { enabled: e.target.checked } }) }), e.target.checked ? 'Automatic mode on.' : 'Automatic mode off: new translations wait for review.')} className="mt-0.5" />
            <span>
              <strong>Automatic translation</strong> — keep every switched-on language translated (menus, section names, stories, videos) and publish machine translations immediately. Readers see a note that the story was machine-translated and <em>not reviewed</em>. Turn off to review each translation before it goes live. Legal pages are never machine-published; the e-paper stays English and Hindi.
            </span>
          </label>
          {manage && settings.auto?.enabled && (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                size="sm"
                data-testid="switch-on-all"
                onClick={() =>
                  void run(async () => {
                    const todo = (langs ?? []).filter((l) => !['en', 'hi'].includes(l.code) && !l.websiteEnabled && l.indicCode);
                    const failed: string[] = [];
                    for (const l of todo) await api(`/translation/languages/${l.code}/switch-on`, { method: 'POST' }).catch((e: unknown) => failed.push(`${l.name}: ${errorMessage(e)}`));
                    if (failed.length) throw new Error(`Not switched on — ${failed.join(' · ')}`);
                    return todo.length;
                  }, (n) => `Switched on ${n as number} Indian language(s). They now appear in the website’s language menu; stories are translated automatically, newest first.`)
                }
              >
                Switch on all Indian languages
              </Button>
              <span className="text-ink-2">About one story a minute per language on this server. Untranslated stories show in their original language until ready.</span>
            </div>
          )}
        </div>
      )}
      <p className="mb-3 text-[13px] text-ink-2">English and Hindi are the newsroom’s own languages. A switched-on language shows its translated stories, and the original of any story still being translated.</p>
      <table className="w-full border-collapse bg-paper" data-testid="site-languages">
        <thead><tr><th className={th}>Language</th><th className={th}>Script</th><th className={th}>IndicTrans2</th><th className={th}>Verified pairs into it</th><th className={th}>On the website</th></tr></thead>
        <tbody>
          {langs?.map((l) => {
            const into = pairs?.filter((p) => p.target === l.code && pairOk(p)).length ?? 0;
            const native = ['en', 'hi'].includes(l.code);
            return (
              <tr key={l.code}>
                <td className={td}><span lang={l.code} dir={l.direction}>{l.nativeName}</span> <span className="text-ink-2">· {l.name} ({l.code})</span></td>
                <td className={td}>{l.script}{l.direction === 'rtl' ? ' · right-to-left' : ''}</td>
                <td className={td}>{l.indicCode ? 'Supported' : '—'}</td>
                <td className={td}>{native ? 'Own language' : into}</td>
                <td className={td}>
                  {native ? <Badge tone="success">Always on</Badge> : manage && settings?.auto?.enabled && !l.websiteEnabled && l.indicCode ? (
                    <Button size="sm" variant="secondary" onClick={() => void run(() => api(`/translation/languages/${l.code}/switch-on`, { method: 'POST' }), `${l.name} switched on. Translation starts automatically.`)}>Switch on</Button>
                  ) : (
                    <label className="flex items-center gap-2"><input type="checkbox" checked={l.websiteEnabled} disabled={!manage || (!l.websiteEnabled && !into)} onChange={(e) => void run(() => api(`/translation/languages/${l.code}`, { method: 'PATCH', body: JSON.stringify({ websiteEnabled: e.target.checked }) }), e.target.checked ? `${l.name} is now on the website.` : `${l.name} taken off the website.`)} aria-label={`Show ${l.name} on the website`} /> {l.websiteEnabled ? 'On' : into ? 'Off' : 'Needs a verified pair'}</label>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {manage && (
        <form
          className="mt-6 flex flex-wrap items-end gap-2 border border-border bg-warm p-3 text-[13px]"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void run(() => api('/translation/languages', { method: 'POST', body: JSON.stringify({ code: f.get('code'), name: f.get('name'), nativeName: f.get('nativeName'), script: f.get('script'), direction: f.get('direction'), group: 'international' }) }), 'Language added (off until a pair into it is verified).');
          }}
        >
          <span className="w-full font-semibold">Add a language</span>
          <Field label="Code (ISO, e.g. it)" name="code" required pattern="[a-z]{2,3}" className="w-28" />
          <Field label="Name" name="name" required className="w-40" />
          <Field label="Native name" name="nativeName" required className="w-40" />
          <Field label="Script (e.g. Latn)" name="script" required pattern="[A-Z][a-z]{3}" defaultValue="Latn" className="w-28" />
          <Select label="Direction" name="direction" defaultValue="ltr"><option value="ltr">Left to right</option><option value="rtl">Right to left</option></Select>
          <Button size="sm" type="submit">Add</Button>
        </form>
      )}
    </>
  );
}
