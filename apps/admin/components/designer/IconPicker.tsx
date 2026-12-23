'use client';

/**
 * "+ Icon": social and contact icons for the page (Instagram, Facebook, X, YouTube, WhatsApp, Telegram,
 * Threads, website, email, phone, location) — in the brand colour, black, white or any colour, with an
 * optional handle or address beside the icon. Drawn as vectors, so they print sharp at any size.
 */
import { useState } from 'react';
import { Button } from '@trieagle/ui';
import { PAGE_ICONS, pageIcon } from '@/lib/icons';
import type { DPage } from '@/lib/designer';

export interface IconSettings {
  icon: string;
  iconColor: string | null;
  label: string;
  heightMm: number;
}

export function IconGlyph({ k, colour, size = 22 }: { k: string; colour?: string | null; size?: number }) {
  const i = pageIcon(k);
  if (!i) return null;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <path d={i.path} fill={colour ?? i.brand} />
    </svg>
  );
}

/** Width of an icon block: the square icon plus room for its label (about 0.36 × height per letter). */
export function iconWidth(heightMm: number, label: string) {
  return Math.round((heightMm + (label ? 1.2 + label.length * heightMm * 0.36 : 0)) * 100) / 100;
}

const COLOURS: { name: string; v: string | null }[] = [
  { name: 'Brand colour', v: null },
  { name: 'Black', v: '#111111' },
  { name: 'White', v: '#ffffff' },
  { name: 'Navy', v: '#0b2545' },
  { name: 'TriEagle red', v: '#c8102e' },
];

/** Icon, colour, label and size controls — used by the "+ Icon" panel and the inspector. */
export function IconControls({ value, onChange }: { value: IconSettings; onChange: (v: IconSettings) => void }) {
  const set = (p: Partial<IconSettings>) => onChange({ ...value, ...p });
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2 text-[12.5px]">
      <div>
        <p className="mb-0.5 font-semibold">Icon</p>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Icon">
          {PAGE_ICONS.map((i) => (
            <button key={i.key} type="button" title={i.label} aria-label={i.label} aria-pressed={value.icon === i.key} data-testid={`icon-${i.key}`} onClick={() => set({ icon: i.key })} className={`flex h-9 w-9 items-center justify-center border bg-paper ${value.icon === i.key ? 'outline outline-2 outline-offset-1 outline-ink' : 'border-border'}`}>
              <IconGlyph k={i.key} colour={value.iconColor} />
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-0.5 font-semibold">Colour</p>
        <div className="flex items-center gap-1">
          {COLOURS.map((c) => (
            <button key={c.name} type="button" title={c.name} aria-label={c.name} onClick={() => set({ iconColor: c.v })} className={`flex h-7 items-center justify-center border px-1.5 text-[11px] ${value.iconColor === c.v ? 'outline outline-2 outline-offset-1 outline-ink' : 'border-border'}`} style={c.v ? { background: c.v, color: c.v === '#ffffff' ? '#111' : '#fff', minWidth: '1.75rem' } : undefined}>
              {c.v ? '' : 'Brand'}
            </button>
          ))}
          <input type="color" value={value.iconColor ?? pageIcon(value.icon)?.brand ?? '#111111'} onChange={(e) => set({ iconColor: e.target.value })} aria-label="Any icon colour" className="h-7 w-8 cursor-pointer border border-border p-0" />
        </div>
      </div>
      <label className="flex flex-col gap-0.5">
        <span className="font-semibold">Text beside it (optional)</span>
        <input value={value.label} onChange={(e) => set({ label: e.target.value.slice(0, 80) })} placeholder="@trieagletimes" className="h-8 w-48 border border-border px-2" data-testid="icon-label" />
      </label>
      <label className="flex flex-col gap-0.5">
        <span className="font-semibold">Size</span>
        <select value={value.heightMm} onChange={(e) => set({ heightMm: Number(e.target.value) })} className="h-8 border border-border px-1" data-testid="icon-size">
          {[5, 6, 8, 10, 12, 16, 20].map((h) => <option key={h} value={h}>{h} mm</option>)}
        </select>
      </label>
    </div>
  );
}

export function IconPicker({ data, onCreate, onClose }: { data: DPage; onCreate: (op: { op: 'create'; type: 'BOX'; name: string; xMm: number; yMm: number; widthMm: number; heightMm: number; styleKey: null; zIndex: number; content: { props: Record<string, unknown> } }, summary: string) => void; onClose: () => void }) {
  const [v, setV] = useState<IconSettings>({ icon: 'instagram', iconColor: null, label: '', heightMm: 8 });
  const add = () => {
    const g = data.page.grid;
    const w = Math.min(iconWidth(v.heightMm, v.label.trim()), data.page.widthMm - g.margins.left - g.margins.right);
    const icon = pageIcon(v.icon)!;
    onCreate(
      {
        op: 'create',
        type: 'BOX',
        name: `icon-${v.icon}-${Math.floor(Math.random() * 900 + 100)}`,
        xMm: g.margins.left,
        yMm: g.margins.top + 20,
        widthMm: w,
        heightMm: v.heightMm,
        styleKey: null,
        zIndex: 6,
        content: { props: { icon: v.icon, iconColor: v.iconColor, label: v.label.trim() || null, border: false } },
      },
      `${icon.label} icon added — drag it where you want it. Copy it with ${navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'}+C and paste with ${navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'}+V (also on other pages).`,
    );
  };
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b border-border bg-warm px-4 py-2" data-testid="icon-picker">
      <IconControls value={v} onChange={setV} />
      <div className="flex gap-1">
        <Button size="sm" onClick={add} data-testid="icon-add">Add icon</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
      </div>
    </div>
  );
}
