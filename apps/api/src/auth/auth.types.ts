import type { Permission } from '@trieagle/shared';

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  /** Session family. Revoking the family invalidates every access token minted in it. */
  fam: string;
  mfa: boolean;
  typ: 'access';
}

export interface MfaChallengeClaims {
  sub: string;
  typ: 'mfa_challenge';
}

/** Attached to `request.user` by the JWT guard. */
export interface AuthenticatedUser {
  id: string;
  email: string;
  displayName: string;
  sessionId: string;
  mfaVerified: boolean;
  mfaEnabled: boolean;
  requiresMfa: boolean;
  mustChangePassword: boolean;
  roles: { key: string; name: string }[];
  permissions: ReadonlySet<Permission>;
}

export interface IssuedTokens {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  sessionId: string;
}

export type LoginResult =
  | { status: 'AUTHENTICATED'; tokens: IssuedTokens }
  | { status: 'MFA_REQUIRED'; challengeToken: string }
  | { status: 'MFA_ENROLLMENT_REQUIRED'; tokens: IssuedTokens };
