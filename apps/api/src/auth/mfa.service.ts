import { Inject, Injectable } from '@nestjs/common';
import { authenticator } from 'otplib';
import { randomInt } from 'node:crypto';
import { ENV, type Env } from '../config/env.js';
import { FieldEncryption } from '../common/crypto/field-encryption.js';

const STEP_SECONDS = 30;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I

/** RFC 6238 TOTP with ±1 step tolerance, replay protection and hashed recovery codes. */
@Injectable()
export class MfaService {
  readonly crypto: FieldEncryption;

  constructor(@Inject(ENV) env: Env) {
    this.crypto = new FieldEncryption(env.FIELD_ENCRYPTION_KEY);
    authenticator.options = { step: STEP_SECONDS, window: 1, digits: 6 };
  }

  generateSecret(): string {
    return authenticator.generateSecret(20);
  }

  otpauthUrl(email: string, secret: string): string {
    return authenticator.keyuri(email, 'Trieagle Times', secret);
  }

  /**
   * Returns the accepted time-step, or null. Rejects codes at or before `lastUsedStep`
   * so an intercepted code cannot be replayed inside its validity window.
   */
  verifyTotp(code: string, secret: string, lastUsedStep: number | null, now = Date.now()): number | null {
    if (!/^\d{6}$/.test(code)) return null;
    const delta = authenticator.checkDelta(code, secret);
    if (delta === null) return null;
    const step = Math.floor(now / 1000 / STEP_SECONDS) + delta;
    if (lastUsedStep !== null && step <= lastUsedStep) return null;
    return step;
  }

  generateRecoveryCodes(count = 10): string[] {
    const part = () => Array.from({ length: 5 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join('');
    return Array.from({ length: count }, () => `${part()}-${part()}`);
  }

  hashRecoveryCode(code: string): string {
    return this.crypto.hmac(code.trim().toUpperCase());
  }
}
