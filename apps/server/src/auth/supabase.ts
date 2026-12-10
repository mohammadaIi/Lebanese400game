/**
 * D29 — accounts sign in with Supabase Auth (email + password, Google, Apple).
 * The game server only checks the Supabase access token once, at
 * `POST /auth/session`, and then issues its own game session token.
 *
 * Newer Supabase projects sign tokens with asymmetric keys published as JWKS;
 * older ones use a shared HS256 secret — both are accepted when configured.
 */
import { UserIdSchema } from '@l400/shared';
import { createRemoteJWKSet, decodeProtectedHeader, type JWTVerifyGetKey, jwtVerify } from 'jose';

export interface SupabaseIdentity {
  /** Supabase Auth user id. */
  authId: string;
  email: string | null;
  /** Name from Google/Apple, if any — only used to suggest a username. */
  name: string | null;
}

export class SupabaseVerifier {
  readonly issuer: string | null;
  private readonly jwks: JWTVerifyGetKey | null;
  private readonly secret: Uint8Array | null;

  constructor(opts: { url: string | null; jwtSecret?: string | null; jwks?: JWTVerifyGetKey }) {
    const base = opts.url ? opts.url.replace(/\/+$/, '') : null;
    this.issuer = base ? `${base}/auth/v1` : null;
    this.jwks = opts.jwks ?? (base ? createRemoteJWKSet(new URL(`${base}/auth/v1/.well-known/jwks.json`)) : null);
    this.secret = opts.jwtSecret ? new TextEncoder().encode(opts.jwtSecret) : null;
  }

  /** False until the owner's Supabase project is configured: guests only. */
  get enabled(): boolean {
    return this.issuer !== null;
  }

  async verify(token: string): Promise<SupabaseIdentity> {
    if (!this.issuer) throw new Error('Accounts are not configured');
    const { alg } = decodeProtectedHeader(token);
    const options = { issuer: this.issuer, audience: 'authenticated' };
    let payload;
    if (alg === 'HS256') {
      if (!this.secret) throw new Error('HS256 tokens need SUPABASE_JWT_SECRET');
      ({ payload } = await jwtVerify(token, this.secret, { ...options, algorithms: ['HS256'] }));
    } else {
      ({ payload } = await jwtVerify(token, this.jwks as JWTVerifyGetKey, { ...options, algorithms: ['ES256', 'RS256', 'EdDSA'] }));
    }
    if (payload.role !== 'authenticated' || payload.is_anonymous === true) throw new Error('Not a signed-in user');
    const authId = UserIdSchema.parse(payload.sub);
    const meta = (payload.user_metadata ?? {}) as Record<string, unknown>;
    const name = [meta.full_name, meta.name, meta.user_name].find((v): v is string => typeof v === 'string' && v.trim().length > 0);
    return { authId, email: typeof payload.email === 'string' ? payload.email : null, name: name ? name.trim().slice(0, 40) : null };
  }
}

/** Deletes Supabase logins (account deletion). Needs the service-role key — server only, never in an app. */
export class SupabaseAdmin {
  constructor(
    private readonly url: string,
    private readonly serviceRoleKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async deleteUser(authId: string): Promise<void> {
    const res = await this.fetchImpl(`${this.url.replace(/\/+$/, '')}/auth/v1/admin/users/${encodeURIComponent(authId)}`, {
      method: 'DELETE',
      headers: { apikey: this.serviceRoleKey, Authorization: `Bearer ${this.serviceRoleKey}` },
    });
    if (!res.ok && res.status !== 404) throw new Error(`Supabase admin delete failed: ${res.status}`);
  }
}
