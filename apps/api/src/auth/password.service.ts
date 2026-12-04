import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { ARGON2_OPTIONS } from '@trieagle/database';

@Injectable()
export class PasswordService {
  private dummyHash: Promise<string> | null = null;

  hash(password: string): Promise<string> {
    return hash(password, ARGON2_OPTIONS);
  }

  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }

  /** Spend comparable time for unknown accounts so response timing does not reveal which emails exist. */
  async burn(password: string): Promise<void> {
    this.dummyHash ??= hash('trieagle-timing-equaliser', ARGON2_OPTIONS);
    await this.verify(await this.dummyHash, password);
  }
}
