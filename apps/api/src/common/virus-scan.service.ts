import { Inject, Injectable, Logger, UnprocessableEntityException } from '@nestjs/common';
import { connect } from 'node:net';
import { Readable } from 'node:stream';
import { ENV, type Env } from '../config/env.js';

export type ScanVerdict = { status: 'CLEAN' } | { status: 'INFECTED'; signature: string } | { status: 'NOT_SCANNED'; reason: string };

/** Files up to this size are scanned before they are stored; larger ones by the background sweep. */
export const SCAN_INLINE_MAX = 50 * 1024 * 1024;

/**
 * Virus scanning with ClamAV (free, GPL-2.0), self-hosted next to the API. Talks clamd's INSTREAM
 * protocol directly over TCP (no extra dependency). Not configured or unreachable → NOT_SCANNED
 * (never a false "clean"); the background sweep scans those later.
 */
@Injectable()
export class VirusScanService {
  private readonly log = new Logger('VirusScan');
  constructor(@Inject(ENV) private readonly env: Env) {}

  get enabled() {
    return Boolean(this.env.CLAMAV_HOST);
  }

  /** Scans a buffer or stream. Resolves with the verdict; never throws for scanner trouble. */
  async scan(input: Buffer | Readable, timeoutMs = 120_000): Promise<ScanVerdict> {
    if (!this.enabled) return { status: 'NOT_SCANNED', reason: 'scanner not configured' };
    return new Promise<ScanVerdict>((resolve) => {
      let settled = false;
      const done = (v: ScanVerdict) => {
        if (settled) return;
        settled = true;
        sock.destroy();
        resolve(v);
      };
      const sock = connect({ host: this.env.CLAMAV_HOST!, port: this.env.CLAMAV_PORT });
      sock.setTimeout(timeoutMs, () => done({ status: 'NOT_SCANNED', reason: 'scanner timed out' }));
      sock.on('error', (e) => done({ status: 'NOT_SCANNED', reason: `scanner unreachable (${e.message})` }));
      let reply = '';
      sock.on('data', (d) => {
        reply += d.toString('utf8');
        if (!reply.includes('\0') && !reply.includes('\n')) return;
        const r = reply.replace(/\0/g, '').trim();
        if (/: OK$/.test(r)) done({ status: 'CLEAN' });
        else if (/ FOUND$/.test(r)) done({ status: 'INFECTED', signature: r.replace(/^stream: /, '').replace(/ FOUND$/, '') });
        else done({ status: 'NOT_SCANNED', reason: `scanner said: ${r.slice(0, 120)}` });
      });
      sock.on('connect', async () => {
        try {
          sock.write('zINSTREAM\0');
          const send = (chunk: Buffer) => {
            const len = Buffer.alloc(4);
            len.writeUInt32BE(chunk.length, 0);
            return new Promise<void>((ok) => (sock.write(Buffer.concat([len, chunk])) ? ok() : sock.once('drain', () => ok())));
          };
          if (Buffer.isBuffer(input)) {
            for (let i = 0; i < input.length; i += 64 * 1024) await send(input.subarray(i, i + 64 * 1024));
          } else {
            for await (const c of input) await send(Buffer.isBuffer(c) ? c : Buffer.from(c as Uint8Array));
          }
          sock.write(Buffer.alloc(4)); // zero-length chunk ends the stream
        } catch (e) {
          done({ status: 'NOT_SCANNED', reason: `scan failed (${(e as Error).message})` });
        }
      });
    });
  }

  /** Scans an upload before it is stored: refuses malware, otherwise returns the status to record. */
  async checkUpload(buf: Buffer, what: string): Promise<'CLEAN' | 'NOT_SCANNED'> {
    if (buf.length > SCAN_INLINE_MAX) return 'NOT_SCANNED';
    const v = await this.scan(buf);
    if (v.status === 'INFECTED') {
      this.log.warn(`Refused infected upload (${what}): ${v.signature}`);
      throw new UnprocessableEntityException({ message: `This file contains malware (${v.signature}) and was refused.`, code: 'VIRUS_FOUND' });
    }
    if (v.status === 'NOT_SCANNED') this.log.warn(`Upload not scanned (${what}): ${v.reason}`);
    return v.status;
  }
}
