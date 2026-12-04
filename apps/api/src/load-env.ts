/**
 * Side-effect module: loads the monorepo .env BEFORE any other module is evaluated.
 * It must be the first import in main.ts (ES imports are hoisted, so a dotenv call in
 * main's body would run after modules that read process.env at import time).
 * Existing environment variables always win over .env values.
 */
import { config } from 'dotenv';
import { resolve } from 'node:path';

config({ path: resolve(__dirname, '../../../.env') });
