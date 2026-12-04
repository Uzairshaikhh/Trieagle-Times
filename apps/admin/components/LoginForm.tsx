'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Field, Logo, ThemeToggle } from '@trieagle/ui';
import { loginSchema, mfaVerifySchema } from '@trieagle/validation';
import { api, ApiError, setAccessToken } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

type LoginResponse =
  | { status: 'AUTHENTICATED' | 'MFA_ENROLLMENT_REQUIRED'; accessToken: string; expiresIn: number }
  | { status: 'MFA_REQUIRED'; challengeToken: string };

/** Shared sign-in form. `panel` selects the Super Admin or Admin panel (enforced by the API). */
export function LoginForm({ panel }: { panel?: 'super-admin' | 'admin' }) {
  const home = panel === 'super-admin' ? '/super-admin/dashboard' : panel === 'admin' ? '/admin/dashboard' : '/';
  const router = useRouter();
  const { me, loading, reload } = useAuth();
  const [step, setStep] = useState<'credentials' | 'mfa'>('credentials');
  const [challenge, setChallenge] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Until React hydrates, a click would submit the form natively. Keep submit disabled
  // until then, and use method="post" so credentials can never land in a URL.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  useEffect(() => {
    if (!loading && me) router.replace(home);
  }, [loading, me, router, home]);

  async function finish(accessToken: string, enrol: boolean) {
    setAccessToken(accessToken);
    window.localStorage.setItem('tt_panel', panel ?? '');
    await reload();
    router.replace(enrol ? '/security?enrol=1' : home);
  }

  async function onCredentials(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    const parsed = loginSchema.safeParse({ email: form.get('email'), password: form.get('password') });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check your details');
    setBusy(true);
    try {
      const res = await api<LoginResponse>('/auth/login', { method: 'POST', body: JSON.stringify({ ...parsed.data, ...(panel ? { panel } : {}) }) });
      if (res.status === 'MFA_REQUIRED') {
        setChallenge(res.challengeToken);
        setStep('mfa');
      } else await finish(res.accessToken, res.status === 'MFA_ENROLLMENT_REQUIRED');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reach the server');
    } finally {
      setBusy(false);
    }
  }

  async function onMfa(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const code = String(new FormData(e.currentTarget).get('code') ?? '').trim();
    const parsed = mfaVerifySchema.safeParse({ challengeToken: challenge, code });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Enter your code');
    setBusy(true);
    try {
      const res = await api<{ accessToken: string }>('/auth/mfa/verify', { method: 'POST', body: JSON.stringify(parsed.data) });
      await finish(res.accessToken, false);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MFA_CHALLENGE_INVALID') setStep('credentials');
      setError(err instanceof ApiError ? err.message : 'Unable to reach the server');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative grid min-h-dvh place-items-center px-4">
      <ThemeToggle className="absolute right-4 top-4" />
      <div className="w-full max-w-[400px]">
        <div className="mb-8 flex flex-col items-center">
          <Logo width={260} priority />
          <p className={panel === 'super-admin' ? 'mt-3 bg-brand-navy px-3 py-1 kicker text-white' : 'mt-3 kicker text-ink-2'}>{panel === 'super-admin' ? 'Super Admin panel' : panel === 'admin' ? 'Admin panel' : 'Newsroom'}</p>
        </div>
        <div className="border border-border bg-paper p-8 shadow-lift">
          {step === 'credentials' ? (
            <form method="post" onSubmit={onCredentials} noValidate className="flex flex-col gap-5">
              <h1 className="font-serif text-[22px] font-semibold">{panel === 'super-admin' ? 'Super Admin sign-in' : panel === 'admin' ? 'Admin sign-in' : 'Sign in'}</h1>
              <Field label="Email" name="email" type="email" autoComplete="username" required autoFocus />
              <Field label="Password" name="password" type="password" autoComplete="current-password" required />
              {error && (
                <p role="alert" className="text-[13px] text-danger">
                  {error}
                </p>
              )}
              <Button type="submit" disabled={busy || !hydrated}>
                {busy ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
          ) : (
            <form method="post" onSubmit={onMfa} noValidate className="flex flex-col gap-5">
              <h1 className="font-serif text-[22px] font-semibold">Two-factor verification</h1>
              <p className="text-[13px] text-ink-2">Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
              <Field label="Verification code" name="code" inputMode="text" autoComplete="one-time-code" required autoFocus maxLength={11} />
              {error && (
                <p role="alert" className="text-[13px] text-danger">
                  {error}
                </p>
              )}
              <Button type="submit" disabled={busy || !hydrated}>
                {busy ? 'Verifying…' : 'Verify'}
              </Button>
              <button type="button" className="text-[13px] text-ink-2 underline-offset-2 hover:underline" onClick={() => setStep('credentials')}>
                Use a different account
              </button>
            </form>
          )}
        </div>
        <p className="mt-6 text-center text-[12px] text-ink-2">Authorised Trieagle Times staff only. Activity is logged.</p>
        {panel && (
          <p className="mt-2 text-center text-[12px] text-ink-2">
            {panel === 'super-admin' ? <>Admins and newsroom staff sign in at <a className="text-navy underline" href="/admin/login">/admin/login</a>.</> : <>Super Admins sign in at <a className="text-navy underline" href="/super-admin/login">/super-admin/login</a>.</>}
          </p>
        )}
      </div>
    </main>
  );
}
