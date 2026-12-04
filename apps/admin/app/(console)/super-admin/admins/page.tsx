'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { PERMISSION_CATALOGUE } from '@trieagle/shared';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';

interface Admin { id: string; displayName: string; email: string; status: string; mfaEnabled: boolean; lastLoginAt: string | null; createdAt: string; permissions: string[] }
type Catalogue = Record<string, { label: string; actions: readonly string[] }>;
const CAT = PERMISSION_CATALOGUE as unknown as Catalogue;
/** Never part of a Normal Admin profile (kept in sync with the API's SUPER_ADMIN_ONLY). */
const RESERVED = new Set(['roles.manage', 'settings.update_system', 'issues.approve', 'issues.publish', 'issues.export_print', 'issues.export_proof', 'epaper.publish', 'epaper.replace', 'templates.approve']);
const all = (m: string) => (CAT[m]?.actions ?? []).map((a) => `${m}.${a}`).filter((p) => !RESERVED.has(p));
const read = (m: string) => (CAT[m]?.actions.includes('read') ? [`${m}.read`] : []);
// `all` already drops reserved permissions (final newspaper authority, platform settings).

/** Starting points; the Super Admin can tick or untick anything afterwards. */
const PRESETS: Record<string, { label: string; perms: string[] }> = {
  full: {
    label: 'Full content & newspaper operations (recommended)',
    perms: [
      ...all('articles'), ...all('categories'), ...all('tags'), ...all('reporters'), ...all('media'), ...all('videos'), ...all('galleries'), 'homepage.manage', ...read('pages'),
      ...read('editions'), ...read('schedules'), ...all('issues'), 'designer.use', ...all('templates'), ...read('compliance'), 'compliance.run',
      ...read('advertisers'), ...read('ad_bookings'), 'epaper.read', 'analytics.read', 'notifications.read',
    ],
  },
  content: { label: 'Website content only', perms: [...all('articles'), ...all('categories'), ...all('tags'), ...all('reporters'), ...all('media'), ...all('videos'), ...all('galleries'), 'homepage.manage', ...read('pages'), 'notifications.read'] },
  newspaper: { label: 'Newspaper preparation only', perms: [...read('articles'), ...all('media'), ...read('editions'), ...all('issues'), 'designer.use', ...all('templates'), ...read('compliance'), 'compliance.run', ...read('ad_bookings')] },
  commercial: { label: 'Advertising & commercial', perms: [...all('advertisers'), ...all('ad_bookings'), ...all('ad_invoices'), ...read('editions'), 'analytics.read'] },
  people: { label: 'HR & careers', perms: [...all('careers'), ...all('applications')] },
};

function PermissionGrid({ value, onChange }: { value: Set<string>; onChange: (v: Set<string>) => void }) {
  const toggle = (p: string) => {
    const n = new Set(value);
    n.has(p) ? n.delete(p) : n.add(p);
    onChange(n);
  };
  return (
    <div className="space-y-3">
      {Object.entries(CAT).map(([m, def]) => {
        const perms = def.actions.map((a) => `${m}.${a}`);
        const allowed = perms.filter((p) => !RESERVED.has(p));
        if (!allowed.length) return null;
        const on = allowed.filter((p) => value.has(p)).length;
        return (
          <fieldset key={m} className="border-b border-border pb-3">
            <legend className="flex w-full items-center justify-between text-[13.5px] font-semibold">
              {def.label}
              <span className="flex gap-2 text-[12px] font-normal">
                <button type="button" className="text-navy hover:underline" onClick={() => onChange(new Set([...value, ...allowed]))}>all</button>
                <button type="button" className="text-ink-2 hover:underline" onClick={() => onChange(new Set([...value].filter((p) => !allowed.includes(p))))}>none</button>
                <span className="text-ink-2">{on}/{allowed.length}</span>
              </span>
            </legend>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
              {perms.map((p) => (
                <label key={p} className={cx('flex items-center gap-1.5', RESERVED.has(p) && 'text-ink-2/60')} title={RESERVED.has(p) ? 'Reserved for Super Admins' : undefined}>
                  <input type="checkbox" checked={value.has(p)} disabled={RESERVED.has(p)} onChange={() => toggle(p)} />
                  {p.split('.')[1]!.replace(/_/g, ' ')}
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

export default function AdminAccountsPage() {
  const { can } = useAuth();
  const { data, reload, error } = useApi<Admin[]>(can('roles.manage') ? '/admin-accounts' : null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Admin | null>(null);
  const [perms, setPerms] = useState<Set<string>>(new Set(PRESETS.full!.perms));
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(null);
  const [temp, setTemp] = useState<{ email: string; password: string } | null>(null);
  const count = useMemo(() => perms.size, [perms]);

  if (!can('roles.manage')) return <Notice>Only Super Admins can manage admin accounts.</Notice>;

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      const r = await api<{ user: { email: string }; temporaryPassword: string }>('/admin-accounts', { method: 'POST', body: JSON.stringify({ email: f.get('email'), displayName: f.get('displayName'), permissions: [...perms] }) });
      setTemp({ email: r.user.email, password: r.temporaryPassword });
      setCreating(false);
      setMsg(null);
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }
  async function savePermissions() {
    if (!editing) return;
    try {
      await api(`/admin-accounts/${editing.id}/permissions`, { method: 'PUT', body: JSON.stringify({ permissions: [...perms] }) });
      setMsg({ tone: 'success', text: `Access for ${editing.displayName} updated. It applies to their next request.` });
      setEditing(null);
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }
  async function setStatus(a: Admin, status: 'ACTIVE' | 'SUSPENDED') {
    if (status === 'SUSPENDED' && !window.confirm(`Suspend ${a.displayName}? They are signed out everywhere immediately.`)) return;
    try {
      await api(`/users/${a.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setMsg({ tone: 'success', text: `${a.displayName} ${status === 'ACTIVE' ? 'reactivated' : 'suspended and signed out'}.` });
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }

  const presetButtons = (
    <div className="mb-4 flex flex-wrap gap-2">
      {Object.entries(PRESETS).map(([k, p]) => (
        <button key={k} type="button" onClick={() => setPerms(new Set(p.perms))} className="border border-border px-2.5 py-1 text-[12.5px] hover:border-navy">
          Start from: {p.label}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <PageHeader
        kicker="Super Admin panel"
        title="Admin accounts"
        description="Normal Admins sign in at /admin/login and can use only what you allow here. Their access is enforced by the server; they cannot raise their own permissions, manage roles or change system security."
        actions={<Button onClick={() => { setCreating(true); setPerms(new Set(PRESETS.full!.perms)); }}>New admin account</Button>}
      />
      {error && <Notice>{error}</Notice>}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {temp && (
        <div role="status" className="mb-6 border-l-[3px] border-gold bg-paper px-5 py-4 text-[14px]">
          <p className="font-semibold">Account created for {temp.email}</p>
          <p className="mt-1">
            Temporary password (shown once): <code className="bg-warm px-1.5 py-0.5 font-mono">{temp.password}</code>
          </p>
          <p className="mt-1 text-[13px] text-ink-2">Give it to them securely. At first sign-in at /admin/login they must choose their own password and set up two-factor authentication.</p>
        </div>
      )}
      <table className="w-full border-collapse text-[14px]">
        <thead>
          <tr className="border-b border-ink text-left text-[11.5px] uppercase tracking-wider text-ink-2">
            <th className="py-2">Admin</th>
            <th>Status</th>
            <th>2FA</th>
            <th>Access</th>
            <th>Last sign-in</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data?.map((a) => (
            <tr key={a.id} className="border-b border-border">
              <td className="py-2.5">
                <span className="font-medium">{a.displayName}</span>
                <span className="block text-[12.5px] text-ink-2">{a.email}</span>
              </td>
              <td>{a.status === 'ACTIVE' ? <Badge tone="success">active</Badge> : <Badge tone="red">{a.status.toLowerCase()}</Badge>}</td>
              <td>{a.mfaEnabled ? 'on' : <span className="text-[#8a5a00]">not yet</span>}</td>
              <td>{a.permissions.length} permissions</td>
              <td>{a.lastLoginAt ? fmtDateTime(a.lastLoginAt) : 'never'}</td>
              <td className="space-x-3 text-right text-[13px]">
                <button className="font-medium text-navy hover:underline" onClick={() => { setEditing(a); setPerms(new Set(a.permissions)); }}>Edit access</button>
                {a.status === 'ACTIVE' ? (
                  <button className="text-danger hover:underline" onClick={() => void setStatus(a, 'SUSPENDED')}>Suspend</button>
                ) : (
                  <button className="text-navy hover:underline" onClick={() => void setStatus(a, 'ACTIVE')}>Reactivate</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && data.length === 0 && <p className="mt-4 text-[14px] text-ink-2">No Normal Admin accounts yet.</p>}

      <Drawer open={creating} title="New admin account" onClose={() => setCreating(false)} width={640}>
        <form onSubmit={create} className="space-y-4">
          <Field label="Full name" name="displayName" required minLength={2} />
          <Field label="Email" name="email" type="email" required />
          <p className="text-[13px] font-semibold">What can this admin manage? ({count} permissions)</p>
          {presetButtons}
          <PermissionGrid value={perms} onChange={setPerms} />
          <Button type="submit" disabled={!perms.size}>Create admin account</Button>
        </form>
      </Drawer>
      <Drawer open={!!editing} title={`Access: ${editing?.displayName ?? ''}`} onClose={() => setEditing(null)} width={640}>
        <p className="mb-3 text-[13px] text-ink-2">{count} permissions selected. Changes apply immediately and are recorded in the audit log.</p>
        {presetButtons}
        <PermissionGrid value={perms} onChange={setPerms} />
        <Button className="mt-4" onClick={() => void savePermissions()} disabled={!perms.size}>Save access</Button>
      </Drawer>
    </>
  );
}
