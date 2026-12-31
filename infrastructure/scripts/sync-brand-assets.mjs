// Copies official brand assets into each Next.js app's public/brand folder.
// The files in /brand/masters are the untouched originals and must never be edited.
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = [
  ['brand/derived/trieagle-times-logo.transparent.png', 'trieagle-times-logo.png'],
  // Lossless WebP of the transparent logo (every visible pixel identical, half the size) for the website.
  ['brand/derived/trieagle-times-logo.transparent.webp', 'trieagle-times-logo.webp'],
  ['brand/derived/trieagle-times-logo.white.png', 'trieagle-times-logo-white-bg.png'],
  ['brand/masters/trieagle-times-masthead.reference.png', 'masthead-reference.png'],
  // The publisher's masthead banner for front pages (v2, 31 Dec 2026: "INVESTIGATION" corrected). Master = their
  // 2764 × 632 file untouched (v1 kept as .v1.png); derived = its sharp design x 529–2234, with 54 px of top
  // decoration and 10 px of the bottom gold line trimmed (no text touched) = 1706 × 568 px, JPEG q92 4:4:4,
  // so it fills the existing 234 × 77.84 mm box at its true shape (nothing on the page moves).
  ['brand/derived/masthead-banner-v2.jpg', 'masthead-banner-v2.jpg'],
];
for (const app of ['web', 'admin']) {
  const out = join(root, 'apps', app, 'public', 'brand');
  mkdirSync(out, { recursive: true });
  for (const [src, dest] of files) {
    const from = join(root, src);
    if (!existsSync(from)) throw new Error(`Missing brand asset: ${src}`);
    cpSync(from, join(out, dest));
  }
}
console.log('Brand assets synced to apps/web and apps/admin.');
