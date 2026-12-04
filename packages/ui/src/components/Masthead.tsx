import { BRAND_COLORS, type LanguageCode } from '@trieagle/shared';
import { cx } from '../cx';
import { Logo } from './Logo';

/** Publication metadata as stored in `publication_profiles` (one per language). */
export interface MastheadProfile {
  tagline: string;
  sectionLabels: string[];
  registrationNumber?: string | null;
  registrationStatement?: string | null;
  registrationVerified?: boolean;
}

export interface MastheadProps {
  profile: MastheadProfile;
  language: LanguageCode;
  /** Already-localised date line, e.g. "Thursday, 26 November 2026". */
  dateLine?: string;
  editionName?: string;
  issueLine?: string; // e.g. "Vol. 1 • No. 214 • Pages 4"
  logoSrc?: string;
  /** Logo width in px; the layout scales around it. */
  logoWidth?: number;
  className?: string;
  /** Show the registration ear (only from configured publisher data). */
  showRegistration?: boolean;
}

const REG_LABEL: Record<LanguageCode, string> = { en: 'Registration No.', hi: 'पंजीकरण सं.' };

/**
 * Editable newspaper masthead composed from separate elements — the official logo,
 * the tagline, the section ear and the registration ear — modelled on the supplied
 * masthead artwork. Nothing is flattened into one image, so every element is
 * configurable per language from the admin panel.
 */
export function Masthead({
  profile,
  language,
  dateLine,
  editionName,
  issueLine,
  logoSrc,
  logoWidth = 560,
  className,
  showRegistration = true,
}: MastheadProps) {
  const hasReg = showRegistration && (profile.registrationNumber || profile.registrationStatement);
  return (
    <header lang={language} className={cx('w-full bg-paper text-ink', className)} aria-label="Masthead">
      <div className="grid grid-cols-1 items-center gap-6 py-5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        {/* Left ear: sections */}
        <ul
          className="hidden self-stretch border-l-[3px] pl-3 md:flex md:flex-col md:justify-center"
          style={{ borderColor: BRAND_COLORS.logoRed }}
          aria-label={language === 'hi' ? 'खंड' : 'Sections'}
        >
          {profile.sectionLabels.map((s) => (
            <li
              key={s}
              className={cx('font-semibold text-brand-navy', language === 'en' ? 'text-[13px] uppercase leading-[1.35] tracking-wide' : 'text-[15px] leading-[1.45]')}
            >
              {s}
            </li>
          ))}
        </ul>

        {/* Centre: logo + tagline */}
        <div className="flex min-w-0 flex-col items-center">
          <Logo width={logoWidth} src={logoSrc} priority />
          <p
            className={cx(
              'mt-2 text-center font-serif font-semibold text-ink',
              language === 'en' ? 'text-[11px] tracking-[0.2em] sm:text-[13px] sm:tracking-[0.42em]' : 'text-[15px]',
            )}
          >
            {profile.tagline}
          </p>
        </div>

        {/* Right ear: registration */}
        {hasReg ? (
          <div
            className="hidden self-stretch border-l-[3px] pl-3 md:flex md:flex-col md:justify-center"
            style={{ borderColor: BRAND_COLORS.logoRed }}
          >
            {profile.registrationNumber ? (
              <p className="font-serif text-[14px] font-bold leading-tight text-brand-navy">
                {REG_LABEL[language]}
                <br />
                {profile.registrationNumber}
              </p>
            ) : null}
            {profile.registrationStatement ? (
              <p className="mt-1 border-t border-border pt-1 text-[11px] leading-snug text-ink-2" lang="en">
                {profile.registrationStatement}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="hidden md:block" />
        )}
      </div>

      {(dateLine || editionName || issueLine) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-y-[3px] border-double border-ink py-1.5 text-[12px] font-medium text-ink-2">
          <span>{dateLine}</span>
          <span className="font-semibold uppercase tracking-wider text-brand-navy">{editionName}</span>
          <span>{issueLine}</span>
        </div>
      )}
    </header>
  );
}
