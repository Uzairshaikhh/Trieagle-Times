import { describe, expect, it } from 'vitest';
import { sniff } from './sniff.js';

const pad = (b: number[]) => Buffer.concat([Buffer.from(b), Buffer.alloc(16)]);

describe('sniff', () => {
  it('detects supported formats from magic bytes', () => {
    expect(sniff(pad([0xff, 0xd8, 0xff, 0xe0]))?.mime).toBe('image/jpeg');
    expect(sniff(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.mime).toBe('image/png');
    expect(sniff(Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.alloc(8)]))?.mime).toBe('image/webp');
    expect(sniff(pad([0x49, 0x49, 0x2a, 0x00]))?.mime).toBe('image/tiff');
    expect(sniff(Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj'))?.kind).toBe('PDF');
  });
  it('rejects SVG, HTML and executables regardless of claimed type', () => {
    expect(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(sniff(Buffer.from('<!doctype html><html><body>hello</body></html>'))).toBeNull();
    expect(sniff(pad([0x4d, 0x5a, 0x90, 0x00]))).toBeNull(); // Windows PE
  });
  it('rejects tiny buffers', () => {
    expect(sniff(Buffer.from([0xff, 0xd8]))).toBeNull();
  });
});

import { sniffVideo } from './sniff.js';
describe('sniffVideo', () => {
  const iso = (brand: string) => Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftyp' + brand, 'latin1'), Buffer.alloc(16)]);
  it('recognises MP4, MOV and M4V by content', () => {
    expect(sniffVideo(iso('isom'))?.ext).toBe('mp4');
    expect(sniffVideo(iso('mp42'))?.ext).toBe('mp4');
    expect(sniffVideo(iso('qt  '))?.ext).toBe('mov');
    expect(sniffVideo(iso('M4V '))?.ext).toBe('m4v');
  });
  it('recognises WebM and MKV', () => {
    const ebml = (doc: string) => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84]), Buffer.from(doc, 'latin1'), Buffer.alloc(16)]);
    expect(sniffVideo(ebml('webm'))?.ext).toBe('webm');
    expect(sniffVideo(ebml('matroska'))?.ext).toBe('mkv');
  });
  it('rejects images, audio and renamed files', () => {
    expect(sniffVideo(iso('heic'))).toBeNull();
    expect(sniffVideo(iso('M4A '))).toBeNull();
    expect(sniffVideo(Buffer.from('%PDF-1.7 not a video at all'))).toBeNull();
    expect(sniffVideo(Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(20).fill(0)]))).toBeNull();
  });
});
