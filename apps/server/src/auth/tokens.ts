import { jwtVerify, SignJWT } from 'jose';
import { DisplayNameSchema, UserIdSchema } from '@l400/shared';

export interface AuthUser {
  id: string;
  displayName: string;
  isGuest: boolean;
}

const ISSUER = 'lebanese400';

/**
 * Session tokens (HS256). Guest accounts today; Phase 5 adds email / Google /
 * Apple via Supabase, verified behind the same `verify()`.
 */
export class TokenService {
  private readonly key: Uint8Array;

  constructor(secret: string) {
    this.key = new TextEncoder().encode(secret);
  }

  issue(user: AuthUser, ttl = '30d'): Promise<string> {
    return new SignJWT({ name: user.displayName, guest: user.isGuest })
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
    return { id, displayName, isGuest: payload.guest === true };
  }
}
