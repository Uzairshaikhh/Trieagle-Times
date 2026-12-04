'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Pagination, Select, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';

interface Role {
  id: string;
  key: string;
  name: string;
  requiresMfa: boolean;
  permissions: string[];
}
interface User {
  id: string;
  email: string;
  displayName: string;
  status: string;
  preferredLanguage: string;
  mfaEnabled: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  roles: { id: string; key: string; name: string; requiresMfa: boolean }[];
}

/** Shows the one-time temporary password with a copy button. */
function TempPassword({ email, password, onDone }: { email: string; password: string; onDone: () => void }) {
  return (
    <div className="space-y-3">
      <p className="text-[13px]">
        Share this temporary password with <strong>{email}</strong> through a secure channel. It is shown <strong>only once</strong>; they must choose a new one at first sign-in.
      </p>
      <code className="block select-all border border-gold/50 bg-warm px-3 py-3 font-mono text-[17px] tracking-wide">{password}</code>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard.writeText(password)}>
          Copy
        </Button>
        <Button size="sm" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  );
}

export default function UsersPage() {
  const { me, can } = useAuth();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams({ page: String(page), pageSize: '25', ...(q ? { q } : {}), ...(status ? { status } : {}) });
  const { data, error, reload } = useApi<{ items: User[]; total: number; page: number; pageSize: number }>(`/users?${qs}`);
  const { data: roles } = useApi<Role[]>(can('roles.read') ? '/rbac/roles' : null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const mine = new Set(me?.permissions ?? []);
  const grantable = (r: Role) => r.permissions.every((p) => mine.has(p));

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      const res = await api<{ user: User; temporaryPassword: string }>('/users', {
        method: 'POST',
        body: JSON.stringify({ email: f.get('email'), displayName: f.get('displayName'), preferredLanguage: f.get('preferredLanguage'), roleIds: f.getAll('roleIds') }),
      });
      setSecret({ email: res.user.email, password: res.temporaryPassword });
      void reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }

  async function update(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const f = new FormData(e.currentTarget);
    const body: Record<string, unknown> = { displayName: f.get('displayName'), preferredLanguage: f.get('preferredLanguage') };
    if (editing.id !== me?.id) {
      body['roleIds'] = f.getAll('roleIds');
      if (can('users.deactivate')) body['status'] = f.get('status');
    }
    try {
      await api(`/users/${editing.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      setEditing(null);
      setMsg({ tone: 'success', text: 'User updated.' });
      void reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }

  async function action(u: User, kind: 'reset-mfa' | 'reset-password') {
    const what = kind === 'reset-mfa' ? `reset two-factor authentication for ${u.displayName}? They will enrol again at next sign-in` : `issue a new temporary password for ${u.displayName}? Their sessions end immediately`;
    if (!window.confirm(`Are you sure you want to ${what}.`)) return;
    try {
      const r = await api<{ temporaryPassword?: string }>(`/users/${u.id}/${kind}`, { method: 'POST' });
      if (r?.temporaryPassword) setSecret({ email: u.email, password: r.temporaryPassword });
      else setMsg({ tone: 'success', text: 'Two-factor authentication reset; all sessions signed out.' });
      setEditing(null);
      void reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }

  const roleBoxes = (selected: string[], disabled: boolean) => (
    <fieldset className="space-y-1.5">
      <legend className="mb-1.5 text-[13px] font-medium">Roles</legend>
      {roles?.map((r) => {
        const ok = grantable(r);
        return (
          <label key={r.id} className={cx('flex items-center gap-2 text-[13px]', (!ok || disabled) && 'text-ink-2')} title={ok ? undefined : 'You cannot grant permissions you do not hold'}>
            <input type="checkbox" name="roleIds" value={r.id} defaultChecked={selected.includes(r.id)} disabled={disabled || !ok} />
            {r.name} {r.requiresMfa && <Badge tone="navy">2FA</Badge>}
          </label>
        );
      })}
    </fieldset>
  );

  return (
    <>
      <PageHeader
        kicker="People"
        title="Users"
        description="Staff accounts and their roles. New users receive a one-time temporary password."
        actions={can('users.create') && <Button onClick={() => { setSecret(null); setCreating(true); }}>New user</Button>}
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Notice>{error}</Notice>
      <div className="mb-4 flex gap-3">
        <input type="search" aria-label="Search users" placeholder="Search name or email…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="h-9 w-72 rounded-sm border border-border bg-paper px-3 text-sm" />
        <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="h-9 rounded-sm border border-border bg-paper px-2 text-sm">
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="DEACTIVATED">Deactivated</option>
        </select>
      </div>
      <table className="w-full border-collapse bg-paper">
        <thead>
          <tr>
            <th className={th}>Name</th>
            <th className={th}>Roles</th>
            <th className={th}>Security</th>
            <th className={th}>Last sign-in</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody>
          {data?.items.map((u) => (
            <tr key={u.id} className={cx(u.status !== 'ACTIVE' && 'text-ink-2')}>
              <td className={td}>
                <p className="font-medium">{u.displayName}</p>
                <p className="text-[12px] text-ink-2">{u.email}</p>
              </td>
              <td className={td}>{u.roles.map((r) => r.name).join(', ') || '—'}</td>
              <td className={cx(td, 'space-x-1')}>
                {u.status !== 'ACTIVE' && <Badge tone="red">{u.status.toLowerCase()}</Badge>}
                {u.mfaEnabled ? <Badge tone="success">2FA</Badge> : u.roles.some((r) => r.requiresMfa) ? <Badge tone="warning">2FA pending</Badge> : null}
                {u.mustChangePassword && <Badge tone="gold">Temp password</Badge>}
                {u.lockedUntil && new Date(u.lockedUntil) > new Date() && <Badge tone="red">Locked</Badge>}
              </td>
              <td className={cx(td, 'whitespace-nowrap text-ink-2')}>{fmtDateTime(u.lastLoginAt)}</td>
              <td className={cx(td, 'text-right')}>
                {can('users.update') && (
                  <button className="text-[13px] text-navy hover:underline" onClick={() => { setSecret(null); setEditing(u); }}>
                    Edit
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}

      <Drawer open={creating} title="New user" onClose={() => setCreating(false)}>
        {secret ? (
          <TempPassword email={secret.email} password={secret.password} onDone={() => { setSecret(null); setCreating(false); }} />
        ) : (
          <form onSubmit={create} className="space-y-4">
            <Field label="Full name" name="displayName" required minLength={2} maxLength={80} />
            <Field label="Work email" name="email" type="email" required />
            <Select label="Preferred interface language" name="preferredLanguage" defaultValue="en">
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </Select>
            {roleBoxes([], false)}
            <Button type="submit">Create user</Button>
          </form>
        )}
      </Drawer>

      <Drawer open={Boolean(editing)} title={editing ? `Edit ${editing.displayName}` : ''} onClose={() => setEditing(null)}>
        {secret ? (
          <TempPassword email={secret.email} password={secret.password} onDone={() => setSecret(null)} />
        ) : (
          editing && (
            <form key={editing.id} onSubmit={update} className="space-y-4">
              <Field label="Full name" name="displayName" defaultValue={editing.displayName} required />
              <Select label="Preferred interface language" name="preferredLanguage" defaultValue={editing.preferredLanguage}>
                <option value="en">English</option>
                <option value="hi">Hindi</option>
              </Select>
              {editing.id === me?.id ? (
                <p className="text-[12.5px] text-ink-2">You cannot change your own roles or status.</p>
              ) : (
                <>
                  {can('users.deactivate') && (
                    <Select label="Account status" name="status" defaultValue={editing.status}>
                      <option value="ACTIVE">Active</option>
                      <option value="SUSPENDED">Suspended</option>
                      <option value="DEACTIVATED">Deactivated</option>
                    </Select>
                  )}
                  {roleBoxes(editing.roles.map((r) => r.id), false)}
                </>
              )}
              <Button type="submit">Save changes</Button>
              {editing.id !== me?.id && (
                <div className="space-y-2 border-t border-border pt-4">
                  <p className="text-[12px] font-semibold uppercase tracking-wider text-ink-2">Account recovery</p>
                  <Button type="button" size="sm" variant="secondary" onClick={() => void action(editing, 'reset-password')}>
                    Issue temporary password
                  </Button>{' '}
                  {can('users.reset_mfa') && editing.mfaEnabled && (
                    <Button type="button" size="sm" variant="danger" onClick={() => void action(editing, 'reset-mfa')}>
                      Reset two-factor
                    </Button>
                  )}
                </div>
              )}
            </form>
          )
        )}
      </Drawer>
    </>
  );
}
