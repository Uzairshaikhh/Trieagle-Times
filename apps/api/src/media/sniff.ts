/**
 * Content-type detection from magic bytes. The client-supplied MIME type and file
 * extension are never trusted. SVG is deliberately unsupported (it can carry script).
 */
export interface Sniffed {
  mime: string;
  ext: string;
  kind: 'IMAGE' | 'PDF' | 'AUDIO';
}

export function sniff(buf: Buffer): Sniffed | null {
  const b = (i: number) => buf[i];
  const ascii = (start: number, len: number) => buf.subarray(start, start + len).toString('latin1');
  if (buf.length < 12) return null;
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return { mime: 'image/jpeg', ext: 'jpg', kind: 'IMAGE' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png', kind: 'IMAGE' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return { mime: 'image/webp', ext: 'webp', kind: 'IMAGE' };
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return { mime: 'image/gif', ext: 'gif', kind: 'IMAGE' };
  if ((b(0) === 0x49 && b(1) === 0x49 && b(2) === 0x2a && b(3) === 0x00) || (b(0) === 0x4d && b(1) === 0x4d && b(2) === 0x00 && b(3) === 0x2a))
    return { mime: 'image/tiff', ext: 'tif', kind: 'IMAGE' };
  if (ascii(0, 5) === '%PDF-') return { mime: 'application/pdf', ext: 'pdf', kind: 'PDF' };
  // Audio (podcasts, interviews): MP3, M4A/AAC, WAV, OGG.
  if (ascii(0, 3) === 'ID3' || (b(0) === 0xff && [0xfb, 0xf3, 0xf2].includes(b(1)!))) return { mime: 'audio/mpeg', ext: 'mp3', kind: 'AUDIO' };
  if (ascii(4, 4) === 'ftyp' && /^(M4A |M4B )/.test(ascii(8, 4))) return { mime: 'audio/mp4', ext: 'm4a', kind: 'AUDIO' };
  if (b(0) === 0xff && (b(1)! & 0xf6) === 0xf0) return { mime: 'audio/aac', ext: 'aac', kind: 'AUDIO' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE') return { mime: 'audio/wav', ext: 'wav', kind: 'AUDIO' };
  if (ascii(0, 4) === 'OggS') return { mime: 'audio/ogg', ext: 'ogg', kind: 'AUDIO' };
  return null;
}

/** Video containers from magic bytes: ISO-BMFF (MP4 / MOV / M4V) and Matroska (WebM / MKV). */
export function sniffVideo(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length < 16) return null;
  const ascii = (start: number, len: number) => buf.subarray(start, start + len).toString('latin1');
  const box = ascii(4, 4);
  if (box === 'ftyp') {
    const brand = ascii(8, 4);
    if (brand === 'qt  ') return { mime: 'video/quicktime', ext: 'mov' };
    if (brand.startsWith('M4V')) return { mime: 'video/x-m4v', ext: 'm4v' };
    if (/^(isom|iso\d|mp4\d|avc1|dash|mmp4|MSNV|NDAS|f4v |3gp\d|3g2\w)$/.test(brand)) return { mime: 'video/mp4', ext: 'mp4' };
    return null; // other ISO-BMFF brands (HEIC images, audio-only M4A…) are not videos
  }
  if (['moov', 'mdat', 'wide', 'free', 'skip', 'pnot'].includes(box)) return { mime: 'video/quicktime', ext: 'mov' };
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    const head = buf.subarray(0, Math.min(buf.length, 64)).toString('latin1');
    return head.includes('webm') ? { mime: 'video/webm', ext: 'webm' } : { mime: 'video/x-matroska', ext: 'mkv' };
  }
  return null;
}
