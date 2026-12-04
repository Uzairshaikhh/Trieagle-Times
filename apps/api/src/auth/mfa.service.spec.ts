import { describe, expect, it } from 'vitest';
import { authenticator } from 'otplib';
import { randomBytes } from 'node:crypto';
import { MfaService } from './mfa.service.js';

const env = { FIELD_ENCRYPTION_KEY: randomBytes(32).toString('base64') } as any;

describe('MfaService', () => {
  const mfa = new MfaService(env);
  const secret = mfa.generateSecret();

  it('accepts a valid current code and returns its time-step', () => {
    const step = mfa.verifyTotp(authenticator.generate(secret), secret, null);
    expect(step).toBe(Math.floor(Date.now() / 30000));
  });
  it('rejects replay of an already-used time-step', () => {
    const code = authenticator.generate(secret);
    const step = mfa.verifyTotp(code, secret, null)!;
    expect(mfa.verifyTotp(code, secret, step)).toBeNull();
  });
  it('rejects malformed and wrong codes', () => {
    expect(mfa.verifyTotp('12345', secret, null)).toBeNull();
    const wrong = String((Number(authenticator.generate(secret)) + 1) % 1_000_000).padStart(6, '0');
    expect(mfa.verifyTotp(wrong, secret, null)).toBeNull();
  });
  it('generates ten unique, well-formed recovery codes and hashes them case-insensitively', () => {
    const codes = mfa.generateRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    expect(mfa.hashRecoveryCode(codes[0]!.toLowerCase())).toBe(mfa.hashRecoveryCode(codes[0]!));
  });
  it('builds an otpauth URL with the publication as issuer', () => {
    expect(mfa.otpauthUrl('a@b.in', secret)).toContain('issuer=Trieagle%20Times');
  });
});
