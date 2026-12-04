import { describe, expect, it } from 'vitest';
import { loginSchema, passwordSchema, totpCodeSchema } from './index.js';

describe('validation', () => {
  it('normalises email to lower case', () => {
    expect(loginSchema.parse({ email: ' Editor@TrieagleTimes.IN ', password: 'x' }).email).toBe('editor@trieagletimes.in');
  });
  it('enforces password policy', () => {
    expect(passwordSchema.safeParse('short').success).toBe(false);
    expect(passwordSchema.safeParse('aaaaaaaaaaaaaaaa').success).toBe(false);
    expect(passwordSchema.safeParse('Password1234').success).toBe(false);
    expect(passwordSchema.safeParse('Monsoon-Press-Desk-42').success).toBe(true);
  });
  it('accepts only 6-digit TOTP codes', () => {
    expect(totpCodeSchema.safeParse('123456').success).toBe(true);
    expect(totpCodeSchema.safeParse('12345a').success).toBe(false);
  });
});
