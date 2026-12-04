/**
 * Argon2id parameters (the @node-rs/argon2 default algorithm is Argon2id).
 * Values follow the OWASP Password Storage Cheat Sheet minimum for Argon2id
 * (19 MiB memory, 2 iterations, 1 lane). Raise memoryCost as hardware allows.
 */
export const ARGON2_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1, outputLen: 32 } as const;
