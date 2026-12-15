'use client';

/**
 * Layout run for an automatic Hindi edition. Opened by the API in its own headless browser with
 * a short-lived layout token (never by people): fits every page and continues stories, then
 * reports to the API through `window.__TT_LAYOUT_REPORT__`.
 */
import { use, useEffect, useState } from 'react';
import { DomMeasurer, type Measurer } from '@trieagle/layout-engine';
import { loadDesignFonts } from '@/lib/auto-layout';
import type { DPage } from '@/lib/designer';
import { layoutIssue, type LayoutApi } from '@/lib/issue-layout';

type Win = Window & { __TT_LAYOUT_DONE__?: boolean; __TT_LAYOUT_REPORT__?: unknown };

export default function LayoutRun({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ token?: string }> }) {
  const { id } = use(params);
  const { token } = use(searchParams);
  const [step, setStep] = useState('Starting…');

  useEffect(() => {
    const api: LayoutApi = async (path, init) => {
      const res = await fetch(`/api/v1${path}`, { ...init, headers: { 'content-type': 'application/json', 'x-tt-csrf': '1', 'x-tt-layout': token ?? '' } });
      const body = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
      if (!res.ok) throw Object.assign(new Error(body?.message ?? `HTTP ${res.status}`), { code: body?.code, status: res.status });
      return body as never;
    };
    let measurer: Measurer | null = null;
    const measurerFor = async (d: DPage) => {
      await loadDesignFonts(d);
      measurer ??= new DomMeasurer(document, d.palette);
      return measurer;
    };
    const w = window as Win;
    layoutIssue(id, api, measurerFor, setStep)
      .then((r) => {
        w.__TT_LAYOUT_REPORT__ = r;
        setStep('Done');
      })
      .catch((e: Error) => {
        w.__TT_LAYOUT_REPORT__ = { pages: 0, continued: [], problems: [], errors: [e.message] };
        setStep(`Stopped: ${e.message}`);
      })
      .finally(() => {
        w.__TT_LAYOUT_DONE__ = true;
      });
  }, [id, token]);

  return <p style={{ fontFamily: 'sans-serif', padding: 20 }}>{step}</p>;
}
