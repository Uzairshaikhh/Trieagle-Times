/**
 * Link policy for editorial content (articles, policy pages): web, e-mail and phone links,
 * or a path on this site ("/en/contact"). Never "//host" (protocol-relative, external),
 * "javascript:", "data:" or other schemes. Used by the API validator, the admin editor and
 * the website renderer so all three agree.
 */
export function isSafeHref(h: string): boolean {
  return h.length <= 2048 && (/^(https?:\/\/|mailto:|tel:\+?[\d\s-]+$)/i.test(h) || /^\/(?![/\\])[^\s]*$/.test(h));
}
export const SAFE_HREF_MESSAGE = 'Links must start with https://, http://, mailto:, tel: or / (a page on this site)';
/** True for links that leave the site (open in a new tab with rel="noopener"). */
export const isExternalHref = (h: string) => /^https?:\/\//i.test(h);
