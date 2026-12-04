'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Badge, Button, Field, SectionLabel, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { api, ApiError } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface Role {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  requiresMfa: boolean;
  userCount: number;
  permissions: string[];
}
interface Group {
  module: string;
  label: string;
  permissions: { key: string; action: string; sensitive: boolean }[];
}

export default function RolesPage() {
  const { can } = useAuth();
  const [roles, setRoles] = useState<Role[]>([]);
  const [catalogue, setCatalogue] = useState<Group[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    Promise.all([api<Role[]>('/rbac/roles'), api<Group[]>('/rbac/permissions')]).then(([r, c]) => {
      setRoles(r);
      setCatalogue(c);
      setSelected((s) => s ?? r[0]?.id ?? null);
    });
  useEffect(() => {
    load().catch((e) => setError(e instanceof ApiError ? e.message : 'Could not load roles'));
  }, []);

  const role = useMemo(() => roles.find((r) => r.id === selected) ?? null, [roles, selected]);
  const editable = creating || (role && !role.isSystem && can('roles.manage'));
  const active = creating ? draft : new Set(role?.permissions ?? []);

  function toggle(key: string) {
    if (!editable) return;
    const next = new Set(creating ? draft : role!.permissions);
    next.has(key) ? next.delete(key) : next.add(key);
    if (creating) setDraft(next);
    else setRoles((rs) => rs.map((r) => (r.id === role!.id ? { ...r, permissions: [...next] } : r)));
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    try {
      if (creating) {
        const created = await api<{ id: string }>('/rbac/roles', {
          method: 'POST',
          body: JSON.stringify({ name: form.get('name'), description: form.get('description') || undefined, requiresMfa: form.get('requiresMfa') === 'on', permissions: [...draft] }),
        });
        setCreating(false);
        setDraft(new Set());
        await load();
        setSelected(created.id);
      } else if (role) {
        await api(`/rbac/roles/${role.id}`, { method: 'PATCH', body: JSON.stringify({ permissions: role.permissions }) });
        await load();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Save failed');
    }
  }

  return (
    <>
      <PageHeader
        kicker="People"
        title="Roles & permissions"
        description="System roles are defined in code and kept in sync. Create custom roles from any combination of permissions."
        actions={
          can('roles.manage') && (
            <Button
              variant="secondary"
              onClick={() => {
                setCreating(true);
                setDraft(new Set());
              }}
            >
              New custom role
            </Button>
          )
        }
      />
      {error && (
        <p role="alert" className="mb-6 text-[13px] text-danger">
          {error}
        </p>
      )}
      <div className="grid gap-8 xl:grid-cols-[280px_minmax(0,1fr)]">
        <ul className="divide-y divide-border self-start border-y border-border">
          {roles.map((r) => (
            <li key={r.id}>
              <button
                onClick={() => {
                  setCreating(false);
                  setSelected(r.id);
                }}
                className={cx('w-full px-3 py-3 text-left hover:bg-paper', !creating && r.id === selected && 'bg-paper')}
              >
                <span className="flex items-center gap-2 text-[14px] font-medium">
                  {r.name} {r.requiresMfa && <Badge tone="navy">2FA</Badge>}
                </span>
                <span className="text-[12px] text-ink-2">
                  {r.isSystem ? 'System role' : 'Custom role'} · {r.userCount} {r.userCount === 1 ? 'user' : 'users'} · {r.permissions.length} permissions
                </span>
              </button>
            </li>
          ))}
        </ul>

        <form onSubmit={save} className="min-w-0">
          {creating ? (
            <div className="mb-6 grid gap-4 border border-border bg-paper p-5 md:grid-cols-2">
              <Field label="Role name" name="name" required minLength={3} maxLength={60} />
              <Field label="Description" name="description" maxLength={500} />
              <label className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" name="requiresMfa" /> Require two-factor authentication
              </label>
              <p className="text-[12px] text-ink-2">Roles holding sensitive permissions always require 2FA.</p>
            </div>
          ) : (
            role && (
              <div className="mb-6">
                <h2 className="font-serif text-[22px] font-semibold">{role.name}</h2>
                <p className="mt-1 text-[13px] text-ink-2">{role.description}</p>
              </div>
            )
          )}

          <div className="grid gap-x-8 gap-y-6 md:grid-cols-2 2xl:grid-cols-3">
            {catalogue.map((g) => (
              <fieldset key={g.module} className="border-t border-ink pt-2">
                <legend className="sr-only">{g.label}</legend>
                <p className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-ink">{g.label}</p>
                {g.permissions.map((p) => (
                  <label key={p.key} className={cx('flex items-center gap-2 py-0.5 text-[13px]', !editable && 'cursor-default')}>
                    <input type="checkbox" checked={active.has(p.key)} onChange={() => toggle(p.key)} disabled={!editable} />
                    <span>{p.action.replace(/_/g, ' ')}</span>
                    {p.sensitive && <span className="text-[10px] font-bold uppercase tracking-wide text-brand-red-fg">sensitive</span>}
                  </label>
                ))}
              </fieldset>
            ))}
          </div>

          {editable && (
            <div className="mt-8 flex gap-3">
              <Button type="submit">{creating ? 'Create role' : 'Save changes'}</Button>
              {creating && (
                <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
                  Cancel
                </Button>
              )}
            </div>
          )}
        </form>
      </div>
    </>
  );
}
