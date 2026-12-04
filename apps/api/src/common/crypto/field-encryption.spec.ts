import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { FieldEncryption } from './field-encryption.js';

describe('FieldEncryption', () => {
  const fe = new FieldEncryption(randomBytes(32).toString('base64'));
  it('round-trips Unicode text', () => {
    expect(fe.decrypt(fe.encrypt('गुप्त-SECRET'))).toBe('गुप्त-SECRET');
  });
  it('uses a fresh IV per encryption', () => {
    expect(fe.encrypt('x')).not.toBe(fe.encrypt('x'));
  });
  it('detects tampering', () => {
    const parts = fe.encrypt('payload').split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => fe.decrypt(parts.join('.'))).toThrow();
  });
  it('rejects keys of the wrong size', () => {
    expect(() => new FieldEncryption(randomBytes(16).toString('base64'))).toThrow();
  });
});
