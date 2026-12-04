import { NextResponse, type NextRequest } from 'next/server';

/**
 * Hindi and English editions live under /hi and /en; the bare root goes to English.
 * Translated website languages (e.g. /mr) have home, section, story, video, page and search
 * views only. Everything else — and above all the e-paper, which exists ONLY in English and
 * Hindi — is served by the English site.
 */
const NATIVE_ONLY = new Set(['epaper', 'careers', 'contact', 'advertise', 'latest', 'live', 'photos', 'shorts', 'team', 'topic', 'author', 'edition', 'podcasts', 'preview', 'rss.xml']);

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (pathname === '/') return NextResponse.redirect(new URL('/en', req.url), 308);
  const [, lang, first, ...rest] = pathname.split('/');
  if (!lang || lang === 'en' || lang === 'hi' || !/^[a-z]{2,3}$/.test(lang) || !first) return NextResponse.next();
  if (NATIVE_ONLY.has(first) || (first === 'videos' && rest.length === 0)) return NextResponse.redirect(new URL(`/en/${[first, ...rest].join('/')}${search}`, req.url), 307);
  return NextResponse.next();
}

export const config = { matcher: ['/', '/((?!api|_next|brand|favicon|icon|apple-icon).*)'] };
