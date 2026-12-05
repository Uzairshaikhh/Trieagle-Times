'use client';

import { useEffect } from 'react';

/**
 * Asks before leaving a page with unsaved work — both when the browser tab is closed/reloaded and
 * when moving to another newsroom page through a link or the menu (which does not unload the page,
 * so the browser alone would not ask).
 */
export function useLeaveGuard(active: boolean, message = 'You have unsaved changes. Leave without saving?') {
  useEffect(() => {
    if (!active) return;
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      const href = a.getAttribute('href') ?? '';
      if (!href.startsWith('/')) return;
      if (!window.confirm(message)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', click, true);
    };
  }, [active, message]);
}
