'use client';

import { useState } from 'react';
import { Button, Field, cx } from '@trieagle/ui';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';
import { Drawer, Notice } from './Kit';

export interface MediaItem {
  id: string;
  kind: 'IMAGE' | 'PDF' | 'AUDIO';
  originalName: string | null;
  mimeType: string;
  widthPx: number | null;
  heightPx: number | null;
  altTextEn: string | null;
  altTextHi: string | null;
  captionEn: string | null;
  captionHi: string | null;
  credit: string | null;
  sourceAttribution: string | null;
  sizeBytes: number;
  createdAt: string;
  urls: { thumb: string | null; web: string | null; audio?: string | null };
  folderId?: string | null;
  assetType?: string | null;
  tags?: string[];
  language?: 'en' | 'hi' | null;
  categoryId?: string | null;
  reporterId?: string | null;
  editionId?: string | null;
  uploadedById?: string | null;
  processingStatus?: string;
  activeVersion?: string;
  versions?: { auto: Record<string, string>; original: Record<string, string> };
  processing?: {
    analysis?: { width: number; height: number; orientation: string; brightness: number; contrast: number; sharpness: number; noise: number; verdicts: string[] };
    edits?: string[];
    warnings?: string[];
    destinations?: { name: string; label: string; width: number; height: number; ok: boolean; note?: string }[];
    upscaled?: boolean;
    printMm?: { at300: number; at200: number };
    error?: string;
  } | null;
  printPpi: { oneColumn: number; fullWidth: number } | null;
}

/** Uploads one file to the library. Returns the stored (or deduplicated) item. */
export async function uploadMedia(file: File, meta: Record<string, string> = {}) {
  const fd = new FormData();
  fd.append('file', file);
  for (const [k, v] of Object.entries(meta)) if (v) fd.append(k, v);
  return api<{ media: MediaItem; deduplicated: boolean }>('/media', { method: 'POST', body: fd });
}

export function MediaPicker({ open, onClose, onPick, kind = 'IMAGE' }: { open: boolean; onClose: () => void; onPick: (m: MediaItem) => void; kind?: 'IMAGE' | 'AUDIO' }) {
  const audio = kind === 'AUDIO';
  const [q, setQ] = useState('');
  const { data, reload } = useApi<{ items: MediaItem[] }>(open ? `/media?kind=${kind}&pageSize=48${q ? `&q=${encodeURIComponent(q)}` : ''}` : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onFile(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    setError(null);
    try {
      const { media } = await uploadMedia(f);
      await reload();
      onPick(media);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer open={open} title={audio ? 'Choose an audio file' : 'Choose an image'} onClose={onClose} width={720}>
      <div className="mb-4 flex items-end gap-3">
        <Field label="Search" name="media-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="File name, caption or credit" className="flex-1" />
        <label className={cx('inline-flex h-10 cursor-pointer items-center rounded-sm border border-navy bg-navy-solid px-4 text-sm font-medium text-white', busy && 'opacity-50')}>
          {busy ? 'Uploading…' : 'Upload new'}
          <input type="file" accept={audio ? 'audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/ogg,.mp3,.m4a,.aac,.wav,.ogg' : 'image/jpeg,image/png,image/webp,image/tiff,image/gif'} className="sr-only" disabled={busy} onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>
      </div>
      <Notice>{error}</Notice>
      <ul className="grid grid-cols-3 gap-3">
        {data?.items.map((m) => (
          <li key={m.id}>
            <button type="button" onClick={() => onPick(m)} className="group block w-full text-left">
              <span className="block aspect-[4/3] overflow-hidden border border-border bg-neutral-50">
                {audio && <span className="flex h-full items-center justify-center text-[28px]" aria-hidden>🎙</span>}
                {m.urls.thumb && <img src={m.urls.thumb} alt={m.altTextEn ?? ''} className="h-full w-full object-cover transition-opacity group-hover:opacity-80" />}
              </span>
              <span className="mt-1 block truncate text-[12px]">{m.captionEn ?? m.originalName}</span>
              <span className="block text-[11px] text-ink-2">
                {audio ? 'Audio' : `${m.widthPx}×${m.heightPx}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {data && data.items.length === 0 && <p className="text-[13px] text-ink-2">{audio ? 'No audio yet. Upload an MP3, M4A, AAC, WAV or OGG file.' : 'No images yet. Upload one to get started.'}</p>}
      <div className="mt-6">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Drawer>
  );
}
