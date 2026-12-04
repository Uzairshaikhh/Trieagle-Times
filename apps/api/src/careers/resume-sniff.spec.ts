import { describe, expect, it } from 'vitest';
import { sniffResume } from './resume-sniff.js';

const zip = (...names: string[]) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(26), ...names.map((n) => Buffer.from(n))]);

describe('sniffResume', () => {
  it('accepts PDF and DOCX by content', () => {
    expect(sniffResume(Buffer.from('%PDF-1.7\n1 0 obj'))).toMatchObject({ ext: 'pdf' });
    expect(sniffResume(zip('[Content_Types].xml', 'word/document.xml'))).toMatchObject({ ext: 'docx' });
  });
  it('refuses legacy .doc, macro documents, other zips and executables', () => {
    expect(sniffResume(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]))).toHaveProperty('error');
    expect(sniffResume(zip('[Content_Types].xml', 'word/document.xml', 'word/vbaProject.bin'))).toHaveProperty('error');
    expect(sniffResume(zip('[Content_Types].xml', 'xl/workbook.xml'))).toHaveProperty('error');
    expect(sniffResume(Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00'))).toHaveProperty('error');
    expect(sniffResume(Buffer.from('<html><script>'))).toHaveProperty('error');
  });
});
