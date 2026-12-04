import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { loadEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_MFA_CHALLENGE_SECRET: 'b'.repeat(40),
  FIELD_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  CORS_ORIGINS: 'http://localhost:3000, http://localhost:3001',
  STORAGE_DRIVER: 'local',
};

describe('env', () => {
  it('parses a valid configuration', () => {
    const env = loadEnv(base as any);
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:3000', 'http://localhost:3001']);
    expect(env.COOKIE_SECURE).toBe(true);
  });
  it('rejects short secrets and bad keys', () => {
    expect(() => loadEnv({ ...base, JWT_ACCESS_SECRET: 'short' } as any)).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => loadEnv({ ...base, FIELD_ENCRYPTION_KEY: 'abc' } as any)).toThrow(/FIELD_ENCRYPTION_KEY/);
  });
  it('requires S3 credentials when the S3 driver is selected', () => {
    expect(() => loadEnv({ ...base, STORAGE_DRIVER: 's3' } as any)).toThrow(/S3_ACCESS_KEY_ID/);
  });
  it('refuses local storage in production unless it is an absolute mounted folder', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' } as any)).toThrow(/STORAGE_DRIVER=local/);
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', STORAGE_LOCAL_DIR: './storage' } as any)).toThrow(/STORAGE_DRIVER=local/);
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', STORAGE_LOCAL_DIR: '/app/storage', COOKIE_SECURE: 'true', JWT_ACCESS_SECRET: 'a'.repeat(40), JWT_MFA_CHALLENGE_SECRET: 'b'.repeat(40) } as any)).not.toThrow(/STORAGE_DRIVER=local/);
  });
  it('refuses insecure cookies and placeholder secrets in production', () => {
    const prod = { ...base, NODE_ENV: 'production', STORAGE_DRIVER: 's3', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's' };
    expect(() => loadEnv({ ...prod, COOKIE_SECURE: 'false' } as any)).toThrow(/COOKIE_SECURE/);
    expect(() => loadEnv({ ...prod, JWT_ACCESS_SECRET: 'replace-with-' + 'x'.repeat(40) } as any)).toThrow(/Placeholder/);
    expect(loadEnv(prod as any).NODE_ENV).toBe('production');
  });
});
