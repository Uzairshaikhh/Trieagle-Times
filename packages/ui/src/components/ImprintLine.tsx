import type { LanguageCode } from '@trieagle/shared';
import { cx } from '../cx';

export interface ImprintParticulars {
  ownerName?: string | null;
  publisherName?: string | null;
  printerName?: string | null;
  printingPress?: string | null;
  placeOfPrinting?: string | null;
  placeOfPublication?: string | null;
  editorName?: string | null;
  publicationAddress?: string | null;
  registrationNumber?: string | null;
  /** Wording with {{placeholders}}, maintained by the publisher with legal review. */
  imprintTemplate?: string | null;
}

export const IMPRINT_REQUIRED_FIELDS = [
  'ownerName',
  'publisherName',
  'printerName',
  'printingPress',
  'placeOfPrinting',
  'placeOfPublication',
  'editorName',
] as const satisfies readonly (keyof ImprintParticulars)[];

export function missingImprintFields(p: ImprintParticulars): string[] {
  return IMPRINT_REQUIRED_FIELDS.filter((f) => !p[f]?.trim());
}

/** Replaces {{field}} placeholders. Unknown or empty placeholders stay visible as [field]. */
export function renderImprint(p: ImprintParticulars): string | null {
  if (!p.imprintTemplate?.trim()) return null;
  return p.imprintTemplate.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, key: string) => {
    const v = (p as Record<string, unknown>)[key];
    return typeof v === 'string' && v.trim() ? v : `[${key}]`;
  });
}

export interface ImprintLineProps {
  particulars: ImprintParticulars;
  language: LanguageCode;
  /** In editor/preview mode an incomplete imprint is shown as a visible warning, never hidden. */
  mode?: 'publish' | 'preview';
  className?: string;
}

/**
 * Protected imprint component. The statutory wording is NOT hardcoded: it comes from
 * the publication profile's `imprintTemplate`, which the publisher maintains against
 * current PRGI guidance. Placement is a template decision (default: foot of the back page).
 */
export function ImprintLine({ particulars, language, mode = 'publish', className }: ImprintLineProps) {
  const text = renderImprint(particulars);
  const missing = missingImprintFields(particulars);
  if (mode === 'preview' && (!text || missing.length)) {
    return (
      <p role="alert" className={cx('border border-danger px-2 py-1 text-[11px] text-danger', className)}>
        Imprint incomplete — missing: {[...(text ? [] : ['imprint wording']), ...missing].join(', ')}
      </p>
    );
  }
  if (!text) return null;
  return (
    <p lang={language} className={cx('border-t border-rule pt-1 text-[10px] leading-snug text-ink-2', className)} data-protected="imprint">
      {text}
    </p>
  );
}
