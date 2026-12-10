import { jwtVerify, SignJWT } from 'jose';
import { DisplayNameSchema, UserIdSchema } from '@l400/shared';

export interface AuthUser {
  id: string;
  displayName: string;
  isGuest: boolean;
  /** `preset:<id>` / `photo:<version>`; absent in tokens issued before Phase 5a. */
  avatar?: string | null;
}

const ISSUER = 'lebanese400';

/**
 * Game session tokens (HS256) for guests and accounts. Accounts sign in with
 * Supabase (D29); the server checks that login once (`/auth/session`) and then
 * issues one of these, so sockets and rooms work the same for everyone.
 */
export class TokenService {
  private readonly key: Uint8Array;

  constructor(secret: string) {
    this.key = new TextEncoder().encode(secret);
  }

  issue(user: AuthUser, ttl = '30d'): Promise<string> {
    return new SignJWT({ name: user.displayName, guest: user.isGuest, ...(user.avatar ? { av: user.avatar } : {}) })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime(ttl)
      .sign(this.key);
  }

  async verify(token: unknown): Promise<AuthUser> {
    if (typeof token !== 'string' || token.length > 2048) throw new Error('Missing token');
    const { payload } = await jwtVerify(token, this.key, { issuer: ISSUER, algorithms: ['HS256'] });
    const id = UserIdSchema.parse(payload.sub);
    const displayName = DisplayNameSchema.parse(payload.name);
    const avatar = typeof payload.av === 'string' && payload.av.length <= 64 ? payload.av : null;
    return { id, displayName, isGuest: payload.guest === true, avatar };
  }
}
