'use client';

import { useEffect } from 'react';

/**
 * Whole-page website translation for the switched-on Indian languages (/mr, /gu, /ta …).
 *
 * The reader gets the real English website — same header, menus, homepage, sections, footer —
 * with every visible text replaced by its translation from the self-hosted engine. Translations
 * are stored on the server (each text is translated once per language) and remembered in the
 * browser, so pages a reader has seen before open translated straight away. Links stay inside
 * the chosen language. The e-paper is not translated (it stays English and Hindi).
 */
const SKIP = 'script,style,noscript,code,pre,textarea,svg,[data-no-translate],[contenteditable="true"]';
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'] as const;
const NOTICE: Record<string, string> = {
  text: 'This page has been translated automatically by machine from English and has not been reviewed by our editors.',
  link: 'Read in English',
};

type Unit = { set: (v: string) => void; source: string };

export function PageTranslator({ codes }: { codes: Record<string, 'ltr' | 'rtl'> }) {
  useEffect(() => {
    const lang = location.pathname.split('/')[1] ?? '';
    if (!(lang in codes)) return;
    const root = document.documentElement;
    root.lang = lang;
    const norm = (t: string) => t.normalize('NFC').replace(/\s+/g, ' ').trim();
    const wanted = (t: string) => t.length >= 2 && /[A-Za-z]{2}/.test(t);
    const storeKey = `tt-tr:${lang}`;
    const cache = new Map<string, string>();
    try {
      for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(storeKey) ?? '{}') as Record<string, string>)) cache.set(k, v);
    } catch {
      /* nothing remembered yet */
    }
    const save = () => {
      try {
        const entries = [...cache.entries()].slice(-4000); // keep the newest ~4000 texts
        localStorage.setItem(storeKey, JSON.stringify(Object.fromEntries(entries)));
      } catch {
        /* storage full or private mode: translations still work for this page */
      }
    };
    const done = new WeakSet<Node>();
    const origAttr = new WeakMap<Element, Record<string, string>>();
    let applying = false;

    // ── Links stay in the chosen language; the e-paper stays English/Hindi ──
    const relink = (scope: ParentNode) => {
      // Language-switch links (the language menu, "Read in English") must keep pointing where they say.
      scope.querySelectorAll<HTMLAnchorElement>('a[href^="/en"]:not([hreflang]):not([data-no-relink])').forEach((a) => {
        const href = a.getAttribute('href')!;
        if (!/^\/en(\/|$|\?|#)/.test(href) || /^\/en\/epaper/.test(href)) return;
        a.setAttribute('href', `/${lang}${href.slice(3)}`);
      });
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank') return;
      const href = a.getAttribute('href') ?? '';
      if (href.startsWith(`/${lang}/`) || href === `/${lang}`) {
        // Full navigation, so the next page is translated too (the app router would load English).
        e.preventDefault();
        e.stopPropagation();
        location.assign(href);
      }
    };
    document.addEventListener('click', onClick, true);

    // ── A short, honest notice under the header ──
    if (!document.querySelector('[data-tt-mt-notice]')) {
      const bar = document.createElement('div');
      bar.setAttribute('data-tt-mt-notice', '');
      bar.className = 'border-b border-border bg-warning-tint px-4 py-1.5 text-center text-[12.5px] text-ink';
      const span = document.createElement('span');
      span.textContent = `${NOTICE['text']} `;
      const en = document.createElement('a');
      en.href = location.pathname.replace(new RegExp(`^/${lang}`), '/en') || '/en';
      en.className = 'font-semibold underline';
      en.setAttribute('data-no-relink', '');
      en.setAttribute('hreflang', 'en');
      en.textContent = NOTICE['link'] ?? 'English';
      bar.append(span, en);
      const header = document.querySelector('header');
      header ? header.after(bar) : document.body.prepend(bar);
    }

    // ── Collect texts ──
    const collect = (scope: Node): Unit[] => {
      const units: Unit[] = [];
      const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (done.has(n)) continue;
        const el = n.parentElement;
        if (!el || el.closest(SKIP)) continue;
        const raw = n.nodeValue ?? '';
        const t = norm(raw);
        if (!wanted(t)) continue;
        const lead = raw.match(/^\s*/)![0];
        const tail = raw.match(/\s*$/)![0];
        const node = n;
        units.push({ source: t, set: (v) => { node.nodeValue = lead + v + tail; done.add(node); } });
      }
      const els = scope instanceof Element ? [scope, ...scope.querySelectorAll('*')] : [...(scope as ParentNode).querySelectorAll?.('*') ?? []];
      for (const el of els) {
        if (el.closest(SKIP)) continue;
        for (const a of ATTRS) {
          const raw = el.getAttribute(a);
          if (!raw) continue;
          const saved = origAttr.get(el) ?? {};
          if (saved[a] !== undefined && raw !== saved[a]) continue; // already translated
          const t = norm(raw);
          if (!wanted(t)) continue;
          saved[a] = raw;
          origAttr.set(el, saved);
          units.push({ source: t, set: (v) => el.setAttribute(a, v) });
        }
      }
      return units;
    };

    // ── Apply known translations, ask the server for the rest ──
    let polls = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async (units: Unit[]) => {
      applying = true;
      const missing: Unit[] = [];
      for (const u of units) {
        const v = cache.get(u.source);
        if (v) u.set(v);
        else missing.push(u);
      }
      applying = false;
      root.classList.remove('tt-translating');
      if (!missing.length) return;
      const sources = [...new Set(missing.map((u) => u.source))];
      let pending = 0;
      for (let i = 0; i < sources.length; i += 150) {
        const chunk = sources.slice(i, i + 150);
        const r = await fetch(`/api/v1/public/t/${lang}/strings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texts: chunk }) }).catch(() => null);
        if (!r?.ok) return;
        const j = (await r.json()) as { items: (string | null)[]; pending: number };
        chunk.forEach((s, k) => {
          const v = j.items[k];
          if (v) cache.set(s, v);
        });
        pending += j.pending;
      }
      save();
      applying = true;
      const still: Unit[] = [];
      for (const u of missing) {
        const v = cache.get(u.source);
        if (v) u.set(v);
        else still.push(u);
      }
      applying = false;
      // Texts still being translated: check again shortly (up to about 5 minutes).
      if (still.length && pending > 0 && polls++ < 75) {
        clearTimeout(timer);
        timer = setTimeout(() => void run(still), polls < 10 ? 3000 : 6000);
      }
    };

    relink(document);
    document.querySelectorAll<HTMLAnchorElement>('[data-testid="language-menu"] a[hreflang]').forEach((a) => {
      const on = a.getAttribute('hreflang') === lang;
      a.classList.toggle('font-bold', on);
      a.classList.toggle('text-brand-red-fg', on);
      if (on) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
    void run(collect(document.body));
    // Safety: never keep the page hidden for long, even if the server is slow.
    const reveal = setTimeout(() => root.classList.remove('tt-translating'), 1500);

    // New content (menus opening, more stories loading…) is translated as it appears.
    let pendingNodes: Node[] = [];
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const mo = new MutationObserver((list) => {
      if (applying) return;
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach((n) => pendingNodes.push(n));
        else if (m.type === 'characterData' && !done.has(m.target)) pendingNodes.push(m.target.parentElement ?? m.target);
        else if (m.type === 'attributes' && m.target instanceof Element) pendingNodes.push(m.target);
      }
      clearTimeout(debounce);
      debounce = setTimeout(() => {
        const nodes = pendingNodes;
        pendingNodes = [];
        const units: Unit[] = [];
        for (const n of nodes) {
          if (!n.isConnected) continue;
          if (n instanceof Element) relink(n);
          units.push(...collect(n));
        }
        if (units.length) void run(units);
      }, 250);
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
    return () => {
      mo.disconnect();
      clearTimeout(timer);
      clearTimeout(reveal);
      document.removeEventListener('click', onClick, true);
    };
  }, [codes]);
  return null;
}
