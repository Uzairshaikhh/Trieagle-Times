import { config } from 'dotenv';
import path from 'node:path';
import { defineConfig } from 'prisma/config';

// Single source of configuration: the monorepo root .env
config({ path: path.resolve(__dirname, '../../.env') });

export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  migrations: { path: path.join('prisma', 'migrations'), seed: 'tsx src/seed.ts' },
});
