import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createStorage, ObjectNotFoundError, type BucketKind, type Storage } from '@trieagle/storage';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Readable } from 'node:stream';
import { ENV, type Env } from '../config/env.js';

export type { BucketKind };

/**
 * Nest wrapper around @trieagle/storage (shared with the worker). Files reach browsers
 * only through the API with short-lived HMAC-signed URLs, so buckets stay private.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly store: Storage;
  private readonly signingKey: Buffer;

  constructor(@Inject(ENV) env: Env) {
    this.signingKey = createHmac('sha256', Buffer.from(env.FIELD_ENCRYPTION_KEY, 'base64')).update('tt-file-url-v1').digest();
    this.store = createStorage({
      driver: env.STORAGE_DRIVER,
      localDir: env.STORAGE_LOCAL_DIR,
      buckets: { media: env.S3_BUCKET_MEDIA, print: env.S3_BUCKET_PRINT, private: env.S3_BUCKET_PRIVATE },
      s3:
        env.STORAGE_DRIVER === 's3'
          ? { endpoint: env.S3_ENDPOINT, region: env.S3_REGION, accessKeyId: env.S3_ACCESS_KEY_ID!, secretAccessKey: env.S3_SECRET_ACCESS_KEY!, forcePathStyle: env.S3_FORCE_PATH_STYLE }
          : undefined,
    });
  }

  bucketName(kind: BucketKind) {
    return this.store.bucketName(kind);
  }

  put(kind: BucketKind, key: string, body: Buffer, contentType: string) {
    return this.store.put(kind, key, body, contentType);
  }

  putFile(kind: BucketKind, key: string, filePath: string, contentType: string) {
    return this.store.putFile(kind, key, filePath, contentType);
  }

  async getRange(kind: BucketKind, key: string, start?: number, end?: number) {
    try {
      return await this.store.getRange(kind, key, start, end);
    } catch (e) {
      if (e instanceof ObjectNotFoundError) throw new NotFoundException();
      throw e;
    }
  }

  async size(kind: BucketKind, key: string) {
    try {
      return await this.store.size(kind, key);
    } catch (e) {
      if (e instanceof ObjectNotFoundError) throw new NotFoundException();
      throw e;
    }
  }

  /** Signed, expiring query for a private asset other than a media rendition (e.g. a video preview). */
  signToken(subject: string, ttlSeconds = 3600): { exp: number; sig: string } {
    const exp = Math.ceil(Date.now() / 1000 / ttlSeconds) * ttlSeconds + ttlSeconds;
    return { exp, sig: createHmac('sha256', this.signingKey).update(`${subject}:${exp}`).digest('base64url') };
  }

  verifyToken(subject: string, exp: number, sig: string): boolean {
    if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
    const expected = Buffer.from(createHmac('sha256', this.signingKey).update(`${subject}:${exp}`).digest('base64url'));
    const given = Buffer.from(String(sig));
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  async get(kind: BucketKind, key: string): Promise<Readable> {
    try {
      return await this.store.get(kind, key);
    } catch (e) {
      if (e instanceof ObjectNotFoundError) throw new NotFoundException();
      throw e;
    }
  }

  async delete(kind: BucketKind, key: string): Promise<void> {
    try {
      await this.store.delete(kind, key);
    } catch (e) {
      this.logger.warn(`Could not delete ${kind}/${key}: ${(e as Error).message}`);
    }
  }

  /** Signed, expiring path for a media rendition, e.g. /api/v1/files/<id>/web?exp=…&sig=… */
  signFilePath(mediaId: string, rendition: string, ttlSeconds = 3600): string {
    // Round expiry to the TTL window so URLs are stable (cacheable) within a window.
    const exp = Math.ceil(Date.now() / 1000 / ttlSeconds) * ttlSeconds + ttlSeconds;
    return `/api/v1/files/${mediaId}/${rendition}?exp=${exp}&sig=${this.signature(mediaId, rendition, exp)}`;
  }

  verifyFileSignature(mediaId: string, rendition: string, exp: number, sig: string): boolean {
    if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
    const expected = Buffer.from(this.signature(mediaId, rendition, exp));
    const given = Buffer.from(String(sig));
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  private signature(mediaId: string, rendition: string, exp: number) {
    return createHmac('sha256', this.signingKey).update(`${mediaId}:${rendition}:${exp}`).digest('base64url');
  }
}
