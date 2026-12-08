// Derived logo files from the publisher's high-resolution logo (brand/masters/trieagle-times-logo.hires.master.png,
// 2172 × 724). Nothing is redrawn, recoloured or stretched: white becomes transparent by exact
// colour-to-alpha, the artwork is trimmed to its bounding box plus a small margin, and the web copy is
// only scaled evenly. Then run sync-brand-assets.mjs and make-site-icons.cjs.
//   node infrastructure/scripts/derive-brand-logos.cjs
const path = require('node:path');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const sharp = createRequire(path.join(ROOT, 'apps/api/package.json'))('sharp');
const SRC = path.join(ROOT, 'brand/masters/trieagle-times-logo.hires.master.png');
const OUT = path.join(ROOT, 'brand/derived');
const NOISE = 10; // near-white background specks (≤ 10/255 from white) become fully transparent

(async () => {
  const { data, info } = await sharp(SRC).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const rgba = Buffer.alloc(W * H * 4);
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let i = 0, p = 0; i < W * H; i++, p += 3) {
    const r = data[p], g = data[p + 1], b = data[p + 2];
    let a = Math.max(255 - r, 255 - g, 255 - b);
    if (a <= NOISE) a = 0;
    const o = i * 4;
    if (a) {
      const k = 255 / a;
      rgba[o] = Math.round(255 - (255 - r) * k);
      rgba[o + 1] = Math.round(255 - (255 - g) * k);
      rgba[o + 2] = Math.round(255 - (255 - b) * k);
      rgba[o + 3] = a;
      if (a > 40) {
        const x = i % W, y = (i / W) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  const pad = 14;
  const box = { left: Math.max(0, x0 - pad), top: Math.max(0, y0 - pad) };
  box.width = Math.min(W, x1 + pad + 1) - box.left;
  box.height = Math.min(H, y1 + pad + 1) - box.top;
  const trimmed = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).extract(box).png().toBuffer();
  await sharp(trimmed).png({ compressionLevel: 9 }).toFile(path.join(OUT, 'trieagle-times-logo.transparent.png'));
  await sharp(trimmed).flatten({ background: '#ffffff' }).png({ compressionLevel: 9 }).toFile(path.join(OUT, 'trieagle-times-logo.white.png'));
  // Website copy: scaled evenly to 1000 px wide (sharp on 3× phone screens at the header's 320 px; keeps pages fast).
  await sharp(trimmed).resize({ width: 1000, kernel: 'lanczos3' }).webp({ quality: 92, alphaQuality: 100 }).toFile(path.join(OUT, 'trieagle-times-logo.transparent.webp'));
  console.log(`trimmed ${box.width} × ${box.height} (aspect ${(box.width / box.height).toFixed(4)})`);
})();
