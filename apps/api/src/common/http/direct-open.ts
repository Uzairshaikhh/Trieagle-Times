import { ForbiddenException } from '@nestjs/common';

/**
 * Pictures and videos are shown inside the site only. A browser opening the file's address on its
 * own in a tab (typed or pasted, "open in new tab" from another site) sends
 * Sec-Fetch-Dest: document with Sec-Fetch-Site none / cross-site; that is refused, so the file
 * can't be opened bare to save it. <img>/<video> on our pages, the admin (same-site) and
 * crawlers or link previews (which send no Sec-Fetch headers) are unaffected.
 */
export function refuseDirectOpen(headers: Record<string, string | string[] | undefined>, res?: { setHeader(name: string, value: string): unknown }): void {
  // Keep the browser from reusing the copy it saved for the page when the address is opened on its own.
  res?.setHeader('Vary', 'Sec-Fetch-Dest');
  const dest = String(headers['sec-fetch-dest'] ?? '');
  const site = String(headers['sec-fetch-site'] ?? '');
  if (dest === 'document' && (site === 'none' || site === 'cross-site'))
    throw new ForbiddenException({ message: 'This file can only be viewed on trieagletimes.com', code: 'VIEW_ON_SITE' });
}
