/**
 * Video embeds are allow-listed: only YouTube, always through the privacy-enhanced
 * youtube-nocookie.com domain. Arbitrary embed HTML or iframe URLs are never accepted.
 */
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

export function youTubeId(input: string): string | null {
  const s = input.trim();
  if (YT_ID.test(s)) return s;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.replace(/^www\.|^m\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = /^\/(?:shorts|embed|live|v)\/([^/?#]+)/.exec(u.pathname);
      id = m?.[1] ?? null;
    }
  }
  return id && YT_ID.test(id) ? id : null;
}

export const youTubeEmbedUrl = (id: string) => `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`;
export const youTubeThumbnail = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

const VIMEO_ID = /^\d{6,12}$/;
/** Vimeo video id from vimeo.com/123456789, vimeo.com/channels/x/123…, player.vimeo.com/video/123… or a bare id. */
export function vimeoId(input: string): string | null {
  const s = input.trim();
  if (VIMEO_ID.test(s)) return s;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.replace(/^www\./, '');
  if (host !== 'vimeo.com' && host !== 'player.vimeo.com') return null;
  const id = u.pathname.split('/').filter(Boolean).reverse().find((p) => VIMEO_ID.test(p));
  return id ?? null;
}
/** Privacy-friendly Vimeo player (no tracking cookies). */
export const vimeoEmbedUrl = (id: string) => `https://player.vimeo.com/video/${id}?dnt=1`;

/** Recognises a supported external video link. */
export function externalVideo(input: string): { provider: 'YOUTUBE' | 'VIMEO'; id: string } | null {
  const y = youTubeId(input);
  if (y) return { provider: 'YOUTUBE', id: y };
  const v = vimeoId(input);
  return v ? { provider: 'VIMEO', id: v } : null;
}

/** Video files accepted for direct upload, identified by their content (not the extension). */
export const VIDEO_UPLOAD_TYPES = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-matroska': 'mkv', 'video/x-m4v': 'm4v' } as const;
