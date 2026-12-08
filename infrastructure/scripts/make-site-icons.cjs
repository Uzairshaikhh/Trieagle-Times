// Site icons from the publisher's full logo (brand/masters/trieagle-times-logo.hires.master.png): the whole
// logo, white margins trimmed, scaled evenly (never stretched or redrawn) and centred on a white square. Writes apps/web/app/{icon.png, apple-icon.png, favicon.ico}.
//   node infrastructure/scripts/make-site-icons.cjs
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const sharp = createRequire(path.join(ROOT, 'apps/api/package.json'))('sharp');

const SRC = path.join(ROOT, 'brand/masters/trieagle-times-logo.hires.master.png');
const OUT = path.join(ROOT, 'apps/web/app');

(async () => {
  const crop = await sharp(SRC).trim({ background: '#ffffff', threshold: 30 }).toBuffer();
  const at = async (n, pad) => {
    const mark = await sharp(crop).resize(n - 2 * pad, n - 2 * pad, { fit: 'contain', background: '#ffffff', kernel: 'lanczos3' }).toBuffer();
    return sharp({ create: { width: n, height: n, channels: 4, background: '#ffffff' } }).composite([{ input: mark, gravity: 'center' }]).png().toBuffer();
  };
  fs.writeFileSync(path.join(OUT, 'icon.png'), await at(512, 20));
  fs.writeFileSync(path.join(OUT, 'apple-icon.png'), await at(180, 8));
  // favicon.ico: PNG images (16, 32, 48 px) in an ICO container (read by every current browser and by search engines).
  const sizes = [16, 32, 48];
  const pngs = [];
  for (const n of sizes) pngs.push(await at(n, n >= 48 ? 2 : 1));
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = 6 + 16 * sizes.length;
  const dir = sizes.map((n, i) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(n, 0);
    e.writeUInt8(n, 1);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(pngs[i].length, 8);
    e.writeUInt32LE(offset, 12);
    offset += pngs[i].length;
    return e;
  });
  fs.writeFileSync(path.join(OUT, 'favicon.ico'), Buffer.concat([head, ...dir, ...pngs]));
  console.log('icons written');
})();
