import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

/** Every environment variable the API reads, validated once at boot. Fails fast on misconfiguration. */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().url(),
  API_PORT: z.coerce.number().int().default(4000),
  CORS_ORIGINS: z.string().default('').transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  JWT_MFA_CHALLENGE_SECRET: z.string().min(32),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(60).default(14),
  SESSION_ABSOLUTE_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  FIELD_ENCRYPTION_KEY: z
    .string()
    .refine((k) => Buffer.from(k, 'base64').length === 32, 'FIELD_ENCRYPTION_KEY must be 32 bytes, base64-encoded'),
  COOKIE_SECURE: bool.default('true'),
  COOKIE_DOMAIN: z.string().optional(),

  // Object storage. "local" writes to disk for development/testing only.
  STORAGE_DRIVER: z.enum(['s3', 'local']).default('s3'),
  /** ClamAV daemon (clamd) for virus scanning; unset = uploads are recorded as not scanned. */
  CLAMAV_HOST: z.string().optional().transform((v) => v || undefined),
  CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
  STORAGE_LOCAL_DIR: z.string().default('./storage'),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default('ap-south-1'),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_BUCKET_MEDIA: z.string().default('trieagle-media'),
  S3_BUCKET_PRINT: z.string().default('trieagle-print'),
  S3_BUCKET_PRIVATE: z.string().default('trieagle-private'),
  S3_FORCE_PATH_STYLE: bool.default('true'),
  MEDIA_MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(200).default(40),
  /** Internal URL of the admin app; the print renderer opens its /print route. */
  ADMIN_INTERNAL_URL: z.string().url().default('http://localhost:3001'),
  /** Largest video accepted for direct upload (MB). Size it to the server's disk and storage plan. */
  VIDEO_MAX_UPLOAD_MB: z.coerce.number().int().min(10).max(20480).default(4096),
  /** Temporary directory for resumable upload chunks (must have room for the largest upload). */
  UPLOAD_TMP_DIR: z.string().default(''),
  /** Reverse-proxy hops in front of the API (1 = one proxy; the Docker deployment uses 2). */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  /** Minimum effective photo resolution at printed size (printer-specific). */
  PRINT_MIN_PPI: z.coerce.number().int().min(72).max(600).default(200),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `  • ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid API environment configuration:\n${details}`);
  }
  if (parsed.data.STORAGE_DRIVER === 's3' && !(parsed.data.S3_ACCESS_KEY_ID && parsed.data.S3_SECRET_ACCESS_KEY))
    throw new Error('S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required when STORAGE_DRIVER=s3');
  if (parsed.data.NODE_ENV === 'production') {
    // Disk storage is fine on a single server, but only in an absolute folder mounted from the host;
    // a relative path would live inside the container and be lost when it is rebuilt.
    if (parsed.data.STORAGE_DRIVER === 'local' && !source['STORAGE_LOCAL_DIR']?.startsWith('/'))
      throw new Error('STORAGE_DRIVER=local in production needs STORAGE_LOCAL_DIR set to an absolute path on a mounted host folder');
    if (!parsed.data.COOKIE_SECURE) throw new Error('COOKIE_SECURE must be true in production');
    if (/replace-with/i.test(parsed.data.JWT_ACCESS_SECRET + parsed.data.JWT_MFA_CHALLENGE_SECRET))
      throw new Error('Placeholder JWT secrets detected in production');
    if (/REPLACE_WITH/i.test(parsed.data.FIELD_ENCRYPTION_KEY)) throw new Error('Placeholder FIELD_ENCRYPTION_KEY detected in production');
    if (parsed.data.JWT_ACCESS_SECRET === parsed.data.JWT_MFA_CHALLENGE_SECRET) throw new Error('JWT_ACCESS_SECRET and JWT_MFA_CHALLENGE_SECRET must differ');
  }
  return parsed.data;
}

export const ENV = Symbol('ENV');
