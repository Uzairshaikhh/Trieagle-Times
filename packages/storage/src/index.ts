import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { copyFile, mkdir, rm, stat as fsStat, writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { dirname, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';

/**
 * Framework-free object storage used by the API and the worker.
 * `s3` targets any S3-compatible service (AWS S3, MinIO, Cloudflare R2…);
 * `local` writes to disk and is for development and tests only.
 */
export type BucketKind = 'media' | 'print' | 'private';

export interface StorageConfig {
  driver: 's3' | 'local';
  localDir: string;
  buckets: Record<BucketKind, string>;
  s3?: { endpoint?: string; region: string; accessKeyId: string; secretAccessKey: string; forcePathStyle: boolean };
}

export class ObjectNotFoundError extends Error {
  constructor(key: string) {
    super(`Object not found: ${key}`);
  }
}

/** A byte range read for streaming (HTTP Range requests). `end` is inclusive. */
export interface RangeRead {
  stream: Readable;
  size: number;
  start: number;
  end: number;
}

export interface Storage {
  put(kind: BucketKind, key: string, body: Buffer, contentType: string): Promise<void>;
  /** Streams a file from disk into storage (large media; never loads it into memory). */
  putFile(kind: BucketKind, key: string, filePath: string, contentType: string): Promise<void>;
  /** Copies an object to a local file (for processing). */
  getToFile(kind: BucketKind, key: string, filePath: string): Promise<void>;
  /** Object size in bytes. */
  size(kind: BucketKind, key: string): Promise<number>;
  /** Reads bytes start..end (inclusive) of an object; omit both for the whole object. */
  getRange(kind: BucketKind, key: string, start?: number, end?: number): Promise<RangeRead>;
  get(kind: BucketKind, key: string): Promise<Readable>;
  delete(kind: BucketKind, key: string): Promise<void>;
  bucketName(kind: BucketKind): string;
}

export function createStorage(cfg: StorageConfig): Storage {
  const bucket = (k: BucketKind) => cfg.buckets[k];

  if (cfg.driver === 's3') {
    if (!cfg.s3) throw new Error('S3 configuration missing');
    const client = new S3Client({
      region: cfg.s3.region,
      endpoint: cfg.s3.endpoint,
      forcePathStyle: cfg.s3.forcePathStyle,
      credentials: { accessKeyId: cfg.s3.accessKeyId, secretAccessKey: cfg.s3.secretAccessKey },
    });
    return {
      bucketName: bucket,
      async put(kind, key, body, contentType) {
        await client.send(new PutObjectCommand({ Bucket: bucket(kind), Key: key, Body: body, ContentType: contentType }));
      },
      async get(kind, key) {
        try {
          return (await client.send(new GetObjectCommand({ Bucket: bucket(kind), Key: key }))).Body as Readable;
        } catch {
          throw new ObjectNotFoundError(key);
        }
      },
      async delete(kind, key) {
        await client.send(new DeleteObjectCommand({ Bucket: bucket(kind), Key: key }));
      },
      async putFile(kind, key, filePath, contentType) {
        const { size } = await fsStat(filePath);
        await client.send(new PutObjectCommand({ Bucket: bucket(kind), Key: key, Body: createReadStream(filePath), ContentLength: size, ContentType: contentType }));
      },
      async getToFile(kind, key, filePath) {
        await mkdir(dirname(filePath), { recursive: true });
        const body = await this.get(kind, key);
        await pipeline(body, createWriteStream(filePath));
      },
      async size(kind, key) {
        try {
          return Number((await client.send(new HeadObjectCommand({ Bucket: bucket(kind), Key: key }))).ContentLength ?? 0);
        } catch {
          throw new ObjectNotFoundError(key);
        }
      },
      async getRange(kind, key, start, end) {
        const total = await this.size(kind, key);
        const s = start ?? 0;
        const e = Math.min(end ?? total - 1, total - 1);
        try {
          const r = await client.send(new GetObjectCommand({ Bucket: bucket(kind), Key: key, Range: `bytes=${s}-${e}` }));
          return { stream: r.Body as Readable, size: total, start: s, end: e };
        } catch {
          throw new ObjectNotFoundError(key);
        }
      },
    };
  }

  const root = resolve(cfg.localDir);
  const path = (kind: BucketKind, key: string) => {
    const base = resolve(root, bucket(kind));
    const full = resolve(base, key);
    if (!full.startsWith(base + sep)) throw new Error('Invalid storage key'); // path traversal guard
    return full;
  };
  return {
    bucketName: bucket,
    async put(kind, key, body) {
      const p = path(kind, key);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, body, { mode: 0o640 }); // group-readable for the read-only office backup login
    },
    async get(kind, key) {
      const p = path(kind, key);
      if (!existsSync(p)) throw new ObjectNotFoundError(key);
      return createReadStream(p);
    },
    async delete(kind, key) {
      await rm(path(kind, key), { force: true });
    },
    async putFile(kind, key, filePath) {
      const p = path(kind, key);
      await mkdir(dirname(p), { recursive: true });
      await copyFile(filePath, p);
    },
    async getToFile(kind, key, filePath) {
      const p = path(kind, key);
      if (!existsSync(p)) throw new ObjectNotFoundError(key);
      await mkdir(dirname(filePath), { recursive: true });
      await copyFile(p, filePath);
    },
    async size(kind, key) {
      const p = path(kind, key);
      if (!existsSync(p)) throw new ObjectNotFoundError(key);
      return (await fsStat(p)).size;
    },
    async getRange(kind, key, start, end) {
      const p = path(kind, key);
      if (!existsSync(p)) throw new ObjectNotFoundError(key);
      const total = (await fsStat(p)).size;
      const s = start ?? 0;
      const e = Math.min(end ?? total - 1, total - 1);
      return { stream: createReadStream(p, { start: s, end: e }), size: total, start: s, end: e };
    },
  };
}

/** Builds a StorageConfig from the standard environment variables. */
export function storageConfigFromEnv(env: NodeJS.ProcessEnv = process.env): StorageConfig {
  const driver = env['STORAGE_DRIVER'] === 'local' ? 'local' : 's3';
  return {
    driver,
    localDir: env['STORAGE_LOCAL_DIR'] ?? './storage',
    buckets: {
      media: env['S3_BUCKET_MEDIA'] ?? 'trieagle-media',
      print: env['S3_BUCKET_PRINT'] ?? 'trieagle-print',
      private: env['S3_BUCKET_PRIVATE'] ?? 'trieagle-private',
    },
    s3:
      driver === 's3'
        ? {
            endpoint: env['S3_ENDPOINT'] || undefined,
            region: env['S3_REGION'] ?? 'ap-south-1',
            accessKeyId: env['S3_ACCESS_KEY_ID'] ?? '',
            secretAccessKey: env['S3_SECRET_ACCESS_KEY'] ?? '',
            forcePathStyle: (env['S3_FORCE_PATH_STYLE'] ?? 'true') === 'true',
          }
        : undefined,
  };
}
