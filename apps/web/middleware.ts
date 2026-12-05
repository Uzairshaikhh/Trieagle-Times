import { NextResponse, type NextRequest } from 'next/server';
import { SITE_LANGUAGE_CATALOGUE } from '@trieagle/shared';

/**
 * Hindi and English editions live under /hi and /en; the bare root goes to English.
 *
 * Translated website languages (e.g. /mr, /gu, /ta) show the full English website — same header,
 * homepage, sections and footer — and the page translator replaces every visible text with its
 * translation in the reader's browser. So /mr/national/some-story serves /en/national/some-story
 * under the /mr address. The e-paper exists ONLY in English and Hindi and is never translated.
 */
const TRANSLATED = new Set(SITE_LANGUAGE_CATALOGUE.map((l) => l.code).filter((c) => c !== 'en' && c !== 'hi'));

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (pathname === '/') return NextResponse.redirect(new URL('/en', req.url), 308);
  const [, lang, ...rest] = pathname.split('/');
  if (!lang || !TRANSLATED.has(lang)) return NextResponse.next();
  if (rest[0] === 'epaper') return NextResponse.redirect(new URL(`/en/${rest.join('/')}${search}`, req.url), 307);
  const url = req.nextUrl.clone();
  url.pathname = `/en${rest.length ? `/${rest.join('/')}` : ''}`;
  return NextResponse.rewrite(url);
}

export const config = { matcher: ['/', '/((?!api|_next|brand|favicon|icon|apple-icon).*)'] };
