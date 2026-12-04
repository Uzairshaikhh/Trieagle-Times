import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage, ObjectNotFoundError } from './index.js';

const local = () => createStorage({ driver: 'local', localDir: mkdtempSync(join(tmpdir(), 'tt-storage-')), buckets: { media: 'm', print: 'p', private: 'x' } });
const read = async (s: NodeJS.ReadableStream) => {
  const chunks: Buffer[] = [];
  for await (const c of s) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString();
};

describe('local storage driver', () => {
  it('round-trips and deletes objects', async () => {
    const s = local();
    await s.put('private', 'resumes/2026/11/a.pdf', Buffer.from('hello'), 'application/pdf');
    expect(await read(await s.get('private', 'resumes/2026/11/a.pdf'))).toBe('hello');
    await s.delete('private', 'resumes/2026/11/a.pdf');
    await expect(s.get('private', 'resumes/2026/11/a.pdf')).rejects.toBeInstanceOf(ObjectNotFoundError);
  });
  it('keeps buckets separate', async () => {
    const s = local();
    await s.put('media', 'k', Buffer.from('m'), 'text/plain');
    await expect(s.get('private', 'k')).rejects.toBeInstanceOf(ObjectNotFoundError);
  });
  it('refuses path traversal', async () => {
    await expect(local().put('media', '../../etc/passwd', Buffer.from('x'), 'text/plain')).rejects.toThrow(/Invalid storage key/);
  });
});
