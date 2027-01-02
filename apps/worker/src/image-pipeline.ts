/**
 * Automatic photo pipeline — runs in the media worker after every library photo upload.
 *
 * Free, open-source tools only (sharp / libvips). No generative AI: the pipeline never adds,
 * removes or invents anything in a news photograph. It only makes legitimate technical
 * corrections — exposure, contrast, colour balance, noise reduction, restrained sharpening,
 * compression clean-up — and only when the analysis shows they are needed. Crops are centred on
 * the main subject found by libvips' attention detection. Upscaling is interpolation, reported as
 * such (it adds no real detail). The untouched original is always kept.
 */
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { Prisma, PrismaClient } from '@trieagle/database';
import type { Storage } from '@trieagle/storage';

sharp.cache(false);
const MAX_PIXELS = 120_000_000;

export type Stage = 'ANALYSING' | 'EDITING' | 'RESIZING' | 'OPTIMISING';
type R = { key: string; width: number; height: number };

/** Where a photo can be used, with the size the website / player actually needs. */
export const DESTINATIONS = [
  { name: 'lead', label: 'Homepage lead', width: 1600, height: 1000 },
  { name: 'article', label: 'Article image', width: 1600, height: 1067 },
  { name: 'card', label: 'Section card', width: 800, height: 500 },
  { name: 'social', label: 'Social sharing card', width: 1200, height: 630 },
  { name: 'video', label: 'Video thumbnail', width: 1280, height: 720 },
  { name: 'short', label: 'Shorts cover', width: 1080, height: 1920 },
] as const;

interface Analysis {
  width: number;
  height: number;
  orientation: 'portrait' | 'landscape' | 'square';
  format: string;
  megapixels: number;
  brightness: number; // mean luminance 0–255
  contrast: number; // luminance standard deviation
  colourCast: { r: number; g: number; b: number } | null;
  sharpness: number; // edge energy; low = blurry
  noise: number; // residual after a median filter
  bitsPerPixel: number;
  blockiness: number;
  focal: { x: number; y: number };
  verdicts: string[];
}

export async function analyse(buf: Buffer): Promise<Analysis> {
  const img = sharp(buf, { limitInputPixels: MAX_PIXELS }).rotate();
  const meta = await sharp(buf, { limitInputPixels: MAX_PIXELS }).metadata();
  const rotated = (meta.orientation ?? 1) >= 5;
  const width = (rotated ? meta.height : meta.width) ?? 0;
  const height = (rotated ? meta.width : meta.height) ?? 0;
  // Work on a 512 px copy: fast and stable across image sizes.
  // sRGB, transparency flattened on white (screenshots are often Display-P3 PNGs with an alpha channel).
  const small = await img.clone().resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').flatten({ background: '#ffffff' }).removeAlpha().png().toBuffer();
  // stats() describes the image as it was read, BEFORE any operation in the same pipeline: the grey
  // copy must be written out first. (It used to measure the red channel only — a light blue photo
  // read as "very dark", was brightened ×2.4 and came out white. Fixed 2 Jan 2027.)
  const greyBuf = await sharp(small).greyscale().png().toBuffer();
  const grey = sharp(greyBuf);
  const g = (await grey.clone().stats()).channels[0]!;
  const rgb = (await sharp(small).stats()).channels;
  const meanAll = (rgb[0]!.mean + rgb[1]!.mean + rgb[2]!.mean) / 3;
  const castRaw = { r: rgb[0]!.mean - meanAll, g: rgb[1]!.mean - meanAll, b: rgb[2]!.mean - meanAll };
  const castMag = Math.max(Math.abs(castRaw.r), Math.abs(castRaw.g), Math.abs(castRaw.b));
  // Sharpness: standard deviation of a Laplacian (edge) response.
  const edges = await sharp(await grey.clone().convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0], offset: 128 }).png().toBuffer()).stats();
  const sharpness = edges.channels[0]!.stdev;
  // Noise: how much a 3×3 median removes (fine grain), measured on the grey copy.
  const med = await grey.clone().median(3).raw().toBuffer();
  const raw = await grey.clone().raw().toBuffer();
  let diff = 0;
  for (let i = 0; i < raw.length; i++) diff += Math.abs(raw[i]! - med[i]!);
  const noise = diff / raw.length;
  // Main subject: libvips "attention" picks the most salient region (skin tones, saturation, luminance edges).
  const probe = await img.clone().resize({ width: 256, height: 256, fit: 'cover', position: sharp.strategy.attention }).toBuffer({ resolveWithObject: true });
  const scaled = await img.clone().resize({ width: 256, height: 256, fit: 'outside' }).toBuffer({ resolveWithObject: true });
  const ox = -(probe.info.cropOffsetLeft ?? 0);
  const oy = -(probe.info.cropOffsetTop ?? 0);
  const focal = {
    x: Math.min(1, Math.max(0, (ox + 128) / (scaled.info.width || 256))),
    y: Math.min(1, Math.max(0, (oy + 128) / (scaled.info.height || 256))),
  };
  const bitsPerPixel = (buf.length * 8) / Math.max(1, width * height);
  // JPEG blockiness: jumps across 8-pixel block borders compared with jumps inside blocks (native resolution, centre crop).
  let blockiness = 1;
  if (meta.format === 'jpeg') {
    const cw = Math.min(1024, width);
    const ch = Math.min(1024, height);
    const crop = await sharp(buf, { limitInputPixels: MAX_PIXELS }).rotate().extract({ left: Math.max(0, Math.floor((width - cw) / 2 / 8) * 8), top: Math.max(0, Math.floor((height - ch) / 2 / 8) * 8), width: cw, height: ch }).greyscale().raw().toBuffer();
    let edge = 0;
    let inner = 0;
    let ne = 0;
    let ni = 0;
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < cw - 1; x++) {
        const d = Math.abs(crop[y * cw + x]! - crop[y * cw + x + 1]!);
        if (x % 8 === 7) (edge += d), ne++;
        else (inner += d), ni++;
      }
    blockiness = ni && inner > 0 ? edge / ne / (inner / ni) : 1;
  }
  const verdicts: string[] = [];
  if (g.mean < 90) verdicts.push('underexposed');
  else if (g.mean > 190) verdicts.push('overexposed');
  if (g.stdev < 30) verdicts.push('low contrast');
  // A mild tint is a camera/lighting error; a very strong one is intentional (logos, brand colours,
  // sunsets, stage lights) and is left alone.
  if (castMag > 14 && castMag <= 40) verdicts.push('colour cast');
  if (sharpness < 9) verdicts.push('soft / blurry');
  if (noise > 6) verdicts.push('noisy');
  if (meta.format === 'jpeg' && blockiness > 1.35 && bitsPerPixel < 1.2) verdicts.push('heavily compressed');
  return {
    width,
    height,
    orientation: width > height * 1.05 ? 'landscape' : height > width * 1.05 ? 'portrait' : 'square',
    format: meta.format ?? 'unknown',
    megapixels: Math.round((width * height) / 100_000) / 10,
    brightness: Math.round(g.mean),
    contrast: Math.round(g.stdev),
    colourCast: castMag > 14 && castMag <= 40 ? { r: Math.round(castRaw.r), g: Math.round(castRaw.g), b: Math.round(castRaw.b) } : null,
    sharpness: Math.round(sharpness * 10) / 10,
    noise: Math.round(noise * 10) / 10,
    bitsPerPixel: Math.round(bitsPerPixel * 100) / 100,
    blockiness: Math.round(blockiness * 100) / 100,
    focal: { x: Math.round(focal.x * 1000) / 1000, y: Math.round(focal.y * 1000) / 1000 },
    verdicts,
  };
}

/** Applies only the corrections the analysis calls for; a good photo passes through untouched. */
export function correct(input: sharp.Sharp, a: Analysis) {
  const edits: string[] = [];
  let p = input.rotate();
  if (a.verdicts.includes('heavily compressed')) {
    p = p.median(3);
    edits.push('compression artefacts smoothed');
  } else if (a.verdicts.includes('noisy')) {
    p = p.median(3);
    edits.push('noise reduced');
  }
  if (a.verdicts.includes('colour cast') && a.colourCast) {
    // Grey-world balance, limited to ±12 % per channel.
    const avg = 128;
    const gain = (d: number) => Math.min(1.12, Math.max(0.88, avg / Math.max(1, avg + d)));
    p = p.recomb([
      [gain(a.colourCast.r), 0, 0],
      [0, gain(a.colourCast.g), 0],
      [0, 0, gain(a.colourCast.b)],
    ]);
    edits.push('colour balance corrected');
  }
  let mean = a.brightness;
  if (a.verdicts.includes('underexposed')) {
    // Lift towards a natural mid-tone (≈ 115), at most ×2.4, highlights protected by the curve below.
    const factor = Math.min(2.4, Math.max(1.05, 115 / Math.max(15, a.brightness)));
    p = p.modulate({ brightness: factor });
    mean = Math.min(200, a.brightness * factor);
    edits.push(`exposure lifted ×${factor.toFixed(2)}`);
  } else if (a.verdicts.includes('overexposed')) {
    p = p.modulate({ brightness: 0.88 });
    mean = a.brightness * 0.88;
    edits.push('highlights toned down');
  }
  if (a.verdicts.includes('low contrast')) {
    // Gentle stretch around the average so overall brightness stays the same.
    const k = Math.min(1.35, 38 / Math.max(10, a.contrast));
    // Pivot on the current average (after any exposure change) so brightness is preserved.
    p = p.linear(k, mean * (1 - k));
    edits.push(`contrast increased ×${k.toFixed(2)}`);
  }
  if (a.verdicts.includes('soft / blurry') && !a.verdicts.includes('noisy')) {
    p = p.sharpen({ sigma: 1.2, m1: 0.6, m2: 2.2 });
    edits.push('restrained sharpening');
  }
  return { pipeline: p.toColourspace('srgb'), edits };
}

/**
 * Full pipeline for one library photo. Calls `stage` as it moves along, so the newsroom sees
 * real progress. Returns nothing; writes renditions and the processing report.
 */
export async function processImage(prisma: PrismaClient, storage: Storage, mediaId: string, stage: (s: Stage) => Promise<void>) {
  const m = await prisma.media.findUnique({ where: { id: mediaId } });
  if (!m || m.kind !== 'IMAGE') throw new Error('Not a library photo');
  const chunks: Buffer[] = [];
  for await (const c of await storage.get('private', m.storageKey)) chunks.push(c as Buffer);
  const original = Buffer.concat(chunks);

  await stage('ANALYSING');
  const a = await analyse(original);

  await stage('EDITING');
  const fixed = correct(sharp(original, { limitInputPixels: MAX_PIXELS, animated: false }), a);
  let edits = fixed.edits;
  // The corrected master (PNG in memory keeps quality before the final encode).
  let corrected = await fixed.pipeline.png().toBuffer();
  const plain = await sharp(original, { limitInputPixels: MAX_PIXELS, animated: false }).rotate().toColourspace('srgb').png().toBuffer();
  // Safety net: a correction must never wash a photo out (or black it in). If the corrected photo is
  // much brighter or darker than the original, or mostly pure white / black, keep the photo as uploaded.
  const skipped: string[] = [];
  if (edits.length) {
    const look = async (b: Buffer) => {
      const px = await sharp(b).resize({ width: 256, height: 256, fit: 'inside' }).flatten({ background: '#ffffff' }).greyscale().raw().toBuffer();
      let sum = 0, white = 0, black = 0;
      for (const v of px) { sum += v; if (v >= 250) white++; if (v <= 5) black++; }
      return { mean: sum / px.length, white: white / px.length, black: black / px.length };
    };
    const [c, o] = await Promise.all([look(corrected), look(plain)]);
    if (Math.abs(c.mean - o.mean) > 60 || c.white - o.white > 0.25 || c.black - o.black > 0.25) {
      skipped.push(`Automatic corrections (${edits.join(', ')}) were not applied: they would have made the photo ${c.mean > o.mean ? 'washed out' : 'too dark'}. The photo is used as uploaded.`);
      corrected = plain;
      edits = [];
    }
  }

  await stage('RESIZING');
  const month = new Date().toISOString().slice(0, 7).replace('-', '/');
  const stamp = createHash('sha1').update(`${mediaId}${Date.now()}`).digest('hex').slice(0, 8);
  const longSide = Math.max(a.width, a.height);
  const warnings: string[] = [];
  let upscaled = false;
  const put = async (name: string, data: Buffer, info: { width: number; height: number }): Promise<R> => {
    const key = `renditions/${month}/${mediaId}-${stamp}-${name}.webp`;
    await storage.put('media', key, data, 'image/webp');
    return { key, width: info.width, height: info.height };
  };
  const make = async (src: Buffer, max: number, quality: number, allowUp = false) => {
    const enlarge = allowUp && longSide < max && longSide >= max / 2; // never more than 2×
    if (enlarge) upscaled = true;
    const r = await sharp(src).resize({ width: max, height: max, fit: 'inside', withoutEnlargement: !enlarge, kernel: 'lanczos3' }).sharpen({ sigma: 0.6 }).webp({ quality, smartSubsample: true }).toBuffer({ resolveWithObject: true });
    return { data: r.data, info: r.info };
  };

  await stage('OPTIMISING');
  const auto: Record<string, R> = {};
  const orig: Record<string, R> = {};
  let x = await make(corrected, 2000, 82, true);
  auto['web'] = await put('auto-web', x.data, x.info);
  x = await make(corrected, 480, 74);
  auto['thumb'] = await put('auto-thumb', x.data, x.info);
  x = await make(plain, 2000, 82);
  orig['web'] = await put('orig-web', x.data, x.info);
  x = await make(plain, 480, 74);
  orig['thumb'] = await put('orig-thumb', x.data, x.info);
  x = await make(corrected, 2400, 88);
  auto['gallery'] = await put('auto-gallery', x.data, x.info);
  // Corrected full-resolution master for the printed newspaper (only when something was corrected;
  // otherwise print keeps using the untouched original). JPEG q95, no chroma subsampling, no resizing.
  if (edits.length) {
    const pr = await sharp(corrected).flatten({ background: '#ffffff' }).jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer({ resolveWithObject: true });
    const key = `renditions/${month}/${mediaId}-${stamp}-auto-print.jpg`;
    await storage.put('media', key, pr.data, 'image/jpeg');
    auto['print'] = { key, width: pr.info.width, height: pr.info.height };
  }
  // Destination crops centred on the subject.
  const destinations: { name: string; label: string; width: number; height: number; ok: boolean; note?: string }[] = [];
  for (const d of DESTINATIONS) {
    const cover = Math.max(d.width / a.width, d.height / a.height);
    const enough = cover <= 1;
    const r = await sharp(corrected)
      .resize({ width: d.width, height: d.height, fit: 'cover', position: sharp.strategy.attention, withoutEnlargement: false, kernel: 'lanczos3' })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });
    auto[d.name] = await put(`auto-${d.name}`, r.data, r.info);
    if (!enough) upscaled = true;
    destinations.push({ name: d.name, label: d.label, width: r.info.width, height: r.info.height, ok: enough || cover <= 1.5, note: enough ? undefined : cover <= 1.5 ? `enlarged ${cover.toFixed(1)}× (interpolated)` : `too small: enlarged ${cover.toFixed(1)}× (interpolated) — use a larger photo` });
  }
  // Print guidance (newspaper column ≈ 40 mm, full page width ≈ 260 mm).
  const printMm = { at300: Math.round((a.width / 300) * 25.4), at200: Math.round((a.width / 200) * 25.4) };
  if (printMm.at200 < 40) warnings.push(`Too small for print: at 200 ppi it covers only ${printMm.at200} mm (one column is about 40 mm). Use it on the website only, or find a larger original.`);
  else if (printMm.at300 < 130) warnings.push(`Print up to about ${printMm.at200} mm wide at 200 ppi (${printMm.at300} mm at 300 ppi); larger placements will look soft.`);
  if (longSide < 1200) warnings.push(`Low resolution for the website (${a.width}×${a.height}); large slots like the homepage lead will be enlarged.`);

  if (a.verdicts.includes('soft / blurry')) warnings.push('The photo is soft; sharpening helps only a little.');

  if (upscaled) warnings.push('Some versions were enlarged by interpolation — this adds no real detail.');
  warnings.push(...skipped);
  const old = (m.renditions ?? {}) as Record<string, R | Record<string, R>>;
  const active = m.activeVersion === 'original' ? orig : auto;
  const renditions = { ...(old['print'] ? { print: old['print'] } : {}), web: active['web'], thumb: active['thumb'], auto, original: orig } as unknown as Prisma.InputJsonValue;
  await prisma.media.update({
    where: { id: mediaId },
    data: {
      renditions,
      focalX: a.focal.x,
      focalY: a.focal.y,
      processingStatus: 'COMPLETED',
      processing: { analysis: a, edits: edits.length ? edits : ['no corrections needed'], warnings, destinations, upscaled, printMm, at: new Date().toISOString(), tools: 'sharp/libvips (open source); no generative AI' } as unknown as Prisma.InputJsonValue,
    },
  });
  // Remove superseded renditions (keep the cached print file).
  const keep = new Set(Object.values({ ...auto, ...orig }).map((r) => r.key));
  const oldKeys: string[] = [];
  for (const [k, v] of Object.entries(old)) {
    if (k === 'print') continue;
    if (v && typeof v === 'object' && 'key' in v) oldKeys.push((v as R).key);
    else if (v && typeof v === 'object') for (const r of Object.values(v as Record<string, R>)) if (r?.key) oldKeys.push(r.key);
  }
  for (const k of oldKeys) if (!keep.has(k)) await storage.delete('media', k).catch(() => undefined);
}
