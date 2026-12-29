'use client';
import { useEffect } from 'react';

/**
 * Makes pictures and videos hard to save: no right-click / long-press menu on them, no dragging
 * them out, no Ctrl/Cmd+S "save page" (which would save every photo). A website cannot block the
 * device's own screenshot or screen recording; this removes every in-browser way to save media.
 * Text stays readable and selectable; the e-paper "Download PDF" button is the only download.
 */
const MEDIA = 'img, video, picture, canvas, [data-media]';

export function MediaGuard() {
  useEffect(() => {
    const onMenu = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.(MEDIA)) e.preventDefault();
    };
    const onDrag = (e: DragEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.(MEDIA) || (t as HTMLElement | null)?.tagName === 'A' && (t as HTMLElement).querySelector('img')) e.preventDefault();
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) e.preventDefault();
    };
    // Windows "Print Screen" copies the screen to the clipboard; overwrite it (best effort, Chrome/Edge).
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen') navigator.clipboard?.writeText('').catch(() => {});
    };
    document.addEventListener('contextmenu', onMenu, true);
    document.addEventListener('dragstart', onDrag, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('keyup', onKeyUp, true);
    return () => {
      document.removeEventListener('contextmenu', onMenu, true);
      document.removeEventListener('dragstart', onDrag, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('keyup', onKeyUp, true);
    };
  }, []);
  return null;
}
