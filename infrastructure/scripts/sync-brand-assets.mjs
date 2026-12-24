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
  // The publisher's masthead banner for front pages: master = their file 3.0.png untouched; derived = its sharp
  // design (x 430–2330, 1900 × 632 px) as JPEG q92 4:4:4, drawn at its true shape on the page.
  ['brand/derived/masthead-banner.jpg', 'masthead-banner.jpg'],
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
