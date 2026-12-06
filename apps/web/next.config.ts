import type { NextConfig } from 'next';

/** Production CSP: own origin, YouTube's privacy-enhanced player and its thumbnails only. */
const csp = [
  "default-src 'self'",
  "img-src 'self' data: https://i.ytimg.com",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "connect-src 'self'",
  'frame-src https://www.youtube-nocookie.com https://player.vimeo.com',
  "media-src 'self' blob:",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const securityHeaders = [
  ...(process.env.NODE_ENV === 'production' ? [{ key: 'Content-Security-Policy', value: csp }] : []),
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const API = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@trieagle/ui'],
  /** Only PUBLIC API routes are proxied (e.g. the job application form). Admin APIs are never reachable through the website. */
  async rewrites() {
    return [
      { source: '/api/v1/public/:path*', destination: `${API}/api/v1/public/:path*` },
      // Signed, expiring image renditions (articles, galleries, ads).
      { source: '/api/v1/files/:path*', destination: `${API}/api/v1/files/:path*` },
    ];
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Logo and brand files: kept by the browser for a day and refreshed quietly after that.
      { source: '/brand/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=2592000' }] },
    ];
  },
};

export default config;
