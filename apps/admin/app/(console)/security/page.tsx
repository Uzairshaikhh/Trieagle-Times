'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Field, SectionLabel } from '@trieagle/ui';
import { passwordSchema, totpCodeSchema } from '@trieagle/validation';
import { PageHeader } from '@/components/PageHeader';
import { api, ApiError, setAccessToken } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface Session {
  id: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  mfaVerified: boolean;
}

export default function SecurityPage() {
  const { me, reload, logout, needsMfa, needsPassword } = useAuth();
  const [pwMsg, setPwMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [setup, setSetup] = useState<{ qrCodeDataUrl: string; secret: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSessions = useCallback(() => api<Session[]>('/auth/sessions').then(setSessions).catch(() => undefined), []);
  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  async function start() {
    setError(null);
    try {
      setSetup(await api('/auth/mfa/setup', { method: 'POST' }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not start setup');
    }
  }

  async function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const parsed = totpCodeSchema.safeParse(new FormData(e.currentTarget).get('code'));
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Invalid code');
    setBusy(true);
    try {
      const res = await api<{ accessToken: string; recoveryCodes: string[] }>('/auth/mfa/enable', { method: 'POST', body: JSON.stringify({ code: parsed.data }) });
      setAccessToken(res.accessToken);
      setCodes(res.recoveryCodes);
      setSetup(null);
      await reload();
      await loadSessions();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Verification failed');
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const next = String(f.get('newPassword') ?? '');
    if (next !== f.get('confirmPassword')) return setPwMsg({ tone: 'error', text: 'The new passwords do not match.' });
    const policy = passwordSchema.safeParse(next);
    if (!policy.success) return setPwMsg({ tone: 'error', text: policy.error.issues[0]?.message ?? 'Password too weak' });
    try {
      await api('/auth/password', { method: 'POST', body: JSON.stringify({ currentPassword: f.get('currentPassword'), newPassword: next }) });
      form.reset();
      setPwMsg({ tone: 'success', text: 'Password changed. Your other sessions have been signed out.' });
      await reload();
      await loadSessions();
    } catch (err) {
      setPwMsg({ tone: 'error', text: err instanceof ApiError ? err.message : 'Could not change password' });
    }
  }

  async function revoke(id: string) {
    await api(`/auth/sessions/${id}`, { method: 'DELETE' });
    await loadSessions();
  }

  // When two-factor set-up is what blocks the user, show it first (the password form moves below).
  const mfaFirst = needsMfa && !needsPassword;
  const passwordSection = (
      <section className="mb-12 mt-12 max-w-2xl">
        <SectionLabel className="mb-4">Password</SectionLabel>
        <form onSubmit={changePassword} className="space-y-4 border border-border bg-paper p-6">
          <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" required />
          <Field label="New password" name="newPassword" type="password" autoComplete="new-password" required minLength={12} hint="At least 12 characters. A short phrase of unrelated words works well." />
          <Field label="Confirm new password" name="confirmPassword" type="password" autoComplete="new-password" required />
          {pwMsg && (
            <p role={pwMsg.tone === 'error' ? 'alert' : 'status'} className={`text-[13px] ${pwMsg.tone === 'error' ? 'text-danger' : 'text-success'}`}>
              {pwMsg.text}
            </p>
          )}
          <Button type="submit">Change password</Button>
        </form>
      </section>
  );

  return (
    <>
      <PageHeader kicker="Account" title="Account security" description="Two-factor authentication and active sessions for your account." />

      {needsPassword && (
        <div role="alert" className="mb-8 border-l-[3px] border-brand-red bg-paper px-5 py-4">
          <p className="text-[14px] font-semibold">You are using a temporary password.</p>
          <p className="mt-1 text-[13px] text-ink-2">Choose your own password below to continue.</p>
        </div>
      )}

      {!mfaFirst && passwordSection}

      {needsMfa && !codes && !needsPassword && (
        <div role="alert" className="mb-8 border-l-[3px] border-brand-red bg-paper px-5 py-4">
          <p className="text-[14px] font-semibold">Two-factor authentication is required for your role.</p>
          <p className="mt-1 text-[13px] text-ink-2">Set it up below to access the newsroom.</p>
        </div>
      )}

      <section className="mb-12 max-w-2xl">
        <SectionLabel className="mb-4">Two-factor authentication</SectionLabel>
        <div className="border border-border bg-paper p-6">
          <div className="flex items-center gap-3">
            <p className="text-[14px] font-medium">Authenticator app (TOTP)</p>
            {me?.mfa.enabled ? <Badge tone="success">Enabled</Badge> : <Badge tone={me?.mfa.requiredByRole ? 'red' : 'neutral'}>Not enabled</Badge>}
          </div>

          {codes && (
            <div className="mt-5 border border-gold/40 bg-warm p-4">
              <p className="text-[13px] font-semibold">Save your recovery codes now</p>
              <p className="mt-1 text-[12.5px] text-ink-2">Each code works once if you lose your device. They will not be shown again.</p>
              <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-[13px]">
                {codes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          )}

          {!me?.mfa.enabled && !setup && (
            <Button className="mt-5" onClick={() => void start()}>
              Set up two-factor authentication
            </Button>
          )}

          {setup && (
            <form onSubmit={confirm} className="mt-5 grid gap-6 sm:grid-cols-[220px_1fr]">
              <img src={setup.qrCodeDataUrl} alt="QR code for your authenticator app" width={220} height={220} className="border border-border" />
              <div className="flex flex-col gap-4">
                <p className="text-[13px] text-ink-2">Scan the code with an authenticator app, or enter this key manually:</p>
                <code className="break-all bg-neutral-50 px-2 py-1.5 font-mono text-[12.5px]">{setup.secret}</code>
                <Field label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
                <Button type="submit" disabled={busy}>
                  {busy ? 'Verifying…' : 'Verify and enable'}
                </Button>
              </div>
            </form>
          )}
          {error && (
            <p role="alert" className="mt-4 text-[13px] text-danger">
              {error}
            </p>
          )}
        </div>
      </section>

      {mfaFirst && passwordSection}

      <section className="mt-12 max-w-2xl">
        <SectionLabel className="mb-4">Active sessions</SectionLabel>
        <ul className="divide-y divide-border border-y border-border">
          {sessions.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-4 py-3 text-[13px]">
              <div className="min-w-0">
                <p className="truncate">{s.userAgent ?? 'Unknown device'}</p>
                <p className="text-[12px] text-ink-2">
                  {s.ip ?? 'Unknown IP'} · signed in {new Date(s.createdAt).toLocaleString('en-IN')} {s.mfaVerified && '· 2FA verified'}
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => void revoke(s.id)}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
        <Button
          variant="danger"
          className="mt-5"
          onClick={async () => {
            await api('/auth/logout-all', { method: 'POST' });
            await logout();
          }}
        >
          Sign out of all sessions
        </Button>
      </section>
    </>
  );
}
