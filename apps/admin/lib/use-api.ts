'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api-client';

/** Fetches `path` (null = skip). Re-fetches when the path changes; `reload` re-runs it. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const seq = useRef(0);

  const reload = useCallback(async () => {
    if (!path) return;
    const id = ++seq.current;
    setLoading(true);
    try {
      const d = await api<T>(path);
      if (id === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (id === seq.current) setError(e instanceof ApiError ? e.message : 'Could not load data');
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, loading, reload, setData };
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    const details = (e.body as { details?: { message?: string }[] } | null)?.details;
    if (Array.isArray(details) && details.length && details[0]?.message) return `${e.message}: ${details.map((d) => d.message).join('; ')}`;
    return e.message;
  }
  return 'Something went wrong. Please try again.';
}

export const fmtDateTime = (v: string | Date | null | undefined) =>
  v ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(v)) : '—';
export const fmtDate = (v: string | Date | null | undefined) =>
  v ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(v)) : '—';
