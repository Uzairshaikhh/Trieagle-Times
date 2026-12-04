'use client';

import { api, BASE, getAccessToken, refreshSession } from './api-client';

export type UploadState = 'preparing' | 'uploading' | 'paused' | 'finishing' | 'queued' | 'error' | 'cancelled';

export interface UploadProgress {
  key: string;
  fileName: string;
  sizeBytes: number;
  sentBytes: number;
  state: UploadState;
  bytesPerSecond: number;
  error?: string;
  uploadId?: string;
  videoId?: string;
  duplicateOf?: { id: string; title: string } | null;
}

interface Init {
  id: string;
  videoId: string;
  chunkSize: number;
  chunks: number;
  received: number[];
}

/** Remembers unfinished uploads so the same file can resume after a reload (pick the file again). */
const memoryKey = (f: File) => `tt-upload:${f.name}:${f.size}:${f.lastModified}`;

/**
 * Resumable chunked upload of one video file (8 MB chunks, one at a time).
 * pause() stops after aborting the chunk in flight; resume() asks the server which chunks
 * it already has and continues; a failed chunk is retried automatically three times.
 */
export class VideoUploader {
  readonly key = crypto.randomUUID();
  private xhr: XMLHttpRequest | null = null;
  private init: Init | null = null;
  private stopped = false;
  private progress: UploadProgress;
  private started = 0;
  private sentAtStart = 0;

  constructor(
    private readonly file: File,
    private readonly opts: { language?: 'en' | 'hi'; kind?: 'STANDARD' | 'SHORT'; videoId?: string },
    private readonly onChange: (p: UploadProgress) => void,
  ) {
    this.progress = { key: this.key, fileName: file.name, sizeBytes: file.size, sentBytes: 0, state: 'preparing', bytesPerSecond: 0 };
  }

  private emit(patch: Partial<UploadProgress>) {
    this.progress = { ...this.progress, ...patch };
    this.onChange(this.progress);
  }

  async start() {
    this.stopped = false;
    try {
      if (!this.init) {
        const remembered = !this.opts.videoId ? localStorage.getItem(memoryKey(this.file)) : null;
        if (remembered) {
          const s = await api<Init & { status: string }>(`/video-uploads/${remembered}`).catch(() => null);
          if (s && s.status === 'OPEN') this.init = s;
        }
        this.init ??= await api<Init>('/video-uploads', { method: 'POST', body: JSON.stringify({ fileName: this.file.name, sizeBytes: this.file.size, mimeType: this.file.type || undefined, ...this.opts }) });
        localStorage.setItem(memoryKey(this.file), this.init.id);
        this.emit({ uploadId: this.init.id, videoId: this.init.videoId });
      }
      await this.send();
    } catch (e) {
      if (this.stopped) return;
      this.emit({ state: 'error', error: e instanceof Error ? e.message : 'Upload failed' });
    }
  }

  private async send() {
    const init = this.init!;
    const status = await api<{ received: number[] }>(`/video-uploads/${init.id}`);
    const have = new Set(status.received);
    const done = () => [...have].reduce((n, i) => n + Math.min(init.chunkSize, this.file.size - i * init.chunkSize), 0);
    this.started = performance.now();
    this.sentAtStart = done();
    this.emit({ state: 'uploading', sentBytes: done(), error: undefined });
    for (let i = 0; i < init.chunks; i++) {
      if (this.stopped) return;
      if (have.has(i)) continue;
      const blob = this.file.slice(i * init.chunkSize, Math.min(this.file.size, (i + 1) * init.chunkSize));
      let attempt = 0;
      for (;;) {
        try {
          await this.put(i, blob, (loaded) => this.tick(done() + loaded));
          break;
        } catch (e) {
          if (this.stopped) return;
          if (++attempt >= 3) throw e;
          await new Promise((r) => setTimeout(r, 1500 * attempt));
        }
      }
      have.add(i);
      this.tick(done());
    }
    this.emit({ state: 'finishing' });
    const r = await api<{ videoId: string; duplicateOf: { id: string; title: string } | null }>(`/video-uploads/${init.id}/complete`, { method: 'POST' });
    localStorage.removeItem(memoryKey(this.file));
    this.emit({ state: 'queued', sentBytes: this.file.size, videoId: r.videoId, duplicateOf: r.duplicateOf });
  }

  private tick(sent: number) {
    const secs = (performance.now() - this.started) / 1000;
    this.emit({ sentBytes: sent, bytesPerSecond: secs > 0.5 ? (sent - this.sentAtStart) / secs : 0 });
  }

  private put(index: number, blob: Blob, onProgress: (loaded: number) => void, retried = false): Promise<void> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      this.xhr = xhr;
      xhr.open('PUT', `${BASE}/video-uploads/${this.init!.id}/chunks/${index}`);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('X-TT-CSRF', '1');
      const token = getAccessToken();
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.upload.onprogress = (e) => onProgress(e.loaded);
      xhr.onload = async () => {
        if (xhr.status === 401 && !retried && (await refreshSession())) return this.put(index, blob, onProgress, true).then(resolve, reject);
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else {
          let msg = `Upload failed (${xhr.status})`;
          try {
            msg = (JSON.parse(xhr.responseText) as { message?: string }).message ?? msg;
          } catch {
            /* keep generic */
          }
          reject(new Error(msg));
        }
      };
      xhr.onerror = () => reject(new Error('Network error — check the connection; the upload can be resumed'));
      xhr.onabort = () => reject(new Error('aborted'));
      xhr.send(blob);
    });
  }

  pause() {
    this.stopped = true;
    this.xhr?.abort();
    this.emit({ state: 'paused', bytesPerSecond: 0 });
  }

  resume() {
    void this.start();
  }

  async cancel() {
    this.stopped = true;
    this.xhr?.abort();
    if (this.init) await api(`/video-uploads/${this.init.id}`, { method: 'DELETE' }).catch(() => undefined);
    localStorage.removeItem(memoryKey(this.file));
    this.emit({ state: 'cancelled', bytesPerSecond: 0 });
  }
}

export const fmtBytes = (n: number) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(2)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const fmtDuration = (s: number | null | undefined) => (s ? `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(Math.floor(s / 3600) ? 2 : 1, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '—');
