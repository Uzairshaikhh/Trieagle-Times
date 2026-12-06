import { NextResponse, type NextRequest } from 'next/server';
import { SITE_LANGUAGE_CATALOGUE } from '@trieagle/shared';

/**
 * The website is in English (/en) and Hindi (/hi); the bare root goes to English.
 * Addresses of the retired translated languages (/mr, /gu, /ta …) go permanently to the same page
 * in English, so old links and search results keep working.
 */
const RETIRED = new Set(SITE_LANGUAGE_CATALOGUE.map((l) => l.code).filter((c) => c !== 'en' && c !== 'hi'));

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (pathname === '/') return NextResponse.redirect(new URL('/en', req.url), 308);
  const [, lang, ...rest] = pathname.split('/');
  if (!lang || !RETIRED.has(lang)) return NextResponse.next();
  return NextResponse.redirect(new URL(`/en${rest.length ? `/${rest.join('/')}` : ''}${search}`, req.url), 308);
}

export const config = { matcher: ['/', '/((?!api|_next|brand|favicon|icon|apple-icon).*)'] };
