import { NextResponse, type NextRequest } from 'next/server';

/** Hindi and English editions live under /hi and /en. The bare root goes to English. */
export function middleware(req: NextRequest) {
  return NextResponse.redirect(new URL('/en', req.url), 308);
}

export const config = { matcher: ['/'] };
