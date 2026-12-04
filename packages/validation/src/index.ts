import { z } from 'zod';

/**
 * Shared client-side form schemas. The API independently validates every request with
 * class-validator DTOs; these schemas exist for immediate, consistent form feedback.
 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/** NIST SP 800-63B style policy: length over composition rules; reject obvious choices. */
export const COMMON_WEAK_PASSWORDS = new Set([
  'password1234',
  'trieagletimes',
  'trieagle@123',
  'qwertyuiop12',
  '123456789012',
  'admin@123456',
  'newspaper123',
]);

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH)
  .refine((p) => !COMMON_WEAK_PASSWORDS.has(p.toLowerCase()), 'This password is too common')
  .refine((p) => new Set(p).size >= 5, 'Use a less repetitive password');

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(PASSWORD_MAX_LENGTH),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const totpCodeSchema = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app');
export const recoveryCodeSchema = z.string().trim().regex(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/i, 'Recovery codes look like ABCDE-12345');

export const mfaVerifySchema = z.object({
  challengeToken: z.string().min(10),
  code: z.union([totpCodeSchema, recoveryCodeSchema]),
});

export * from './article-body.js';
