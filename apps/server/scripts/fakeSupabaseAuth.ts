/**
 * DEV / TEST ONLY — a tiny stand-in for Supabase Auth (GoTrue), served by the
 * dev-fast server when FAKE_AUTH=1, so end-to-end runs exercise the real
 * supabase-js code without the owner's Supabase project. Never used in
 * production: the production server checks tokens from the real project.
 *
 * Supports what the web and phone apps use: email sign-up (confirmed at once),
 * password sign-in, refresh, get/update user, logout, password-reset request,
 * Google / Apple sign-in with PKCE (a stand-in page where the test types an
 * email, then a one-time code back to the app) and the JWKS the game server
 * verifies tokens with.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { createLocalJWKSet, exportJWK, generateKeyPair, jwtVerify, SignJWT, type JWK } from 'jose';
import { SupabaseAdmin, SupabaseVerifier } from '../src/auth/supabase';

interface FakeUser {
  id: string;
  email: string;
  password: string;
  createdAt: string;
  meta: Record<string, unknown>;
  /** How the account was made; the others it has signed in with too. */
  providers: string[];
}

/** A Google / Apple sign-in waiting for the app to swap its one-time code (PKCE). */
interface PendingCode {
  userId: string;
  challenge: string;
  method: string;
  at: number;
}

const CODE_TTL_MS = 5 * 60_000;
const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function createFakeSupabaseAuth(base: string) {
  const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'fake-1', alg: 'ES256', use: 'sig' };
  const issuer = `${base}/auth/v1`;
  const users = new Map<string, FakeUser>(); // by id
  const refresh = new Map<string, string>(); // refresh token → user id
  const codes = new Map<string, PendingCode>(); // one-time code → who signed in

  const userJson = (u: FakeUser) => ({
    id: u.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: u.email,
    phone: '',
    email_confirmed_at: u.createdAt,
    confirmed_at: u.createdAt,
    last_sign_in_at: new Date().toISOString(),
    app_metadata: { provider: u.providers[0], providers: u.providers },
    user_metadata: u.meta,
    identities: [],
    created_at: u.createdAt,
    updated_at: new Date().toISOString(),
    is_anonymous: false,
  });

  async function session(u: FakeUser) {
    const now = Math.floor(Date.now() / 1000);
    const access = await new SignJWT({ email: u.email, role: 'authenticated', aal: 'aal1', session_id: randomUUID(), is_anonymous: false, user_metadata: u.meta, app_metadata: { provider: u.providers[0] } })
      .setProtectedHeader({ alg: 'ES256', kid: jwk.kid as string, typ: 'JWT' })
      .setSubject(u.id)
      .setIssuer(issuer)
      .setAudience('authenticated')
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);
    const rt = randomUUID();
    refresh.set(rt, u.id);
    return { access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: rt, user: userJson(u) };
  }

  const fail = (reply: FastifyReply, status: number, code: string, msg: string) =>
    reply.code(status).send({ code: status, error_code: code, msg, error: code, error_description: msg, message: msg });

  async function bearerUser(authorization: string | undefined): Promise<FakeUser | null> {
    if (!authorization?.startsWith('Bearer ')) return null;
    try {
      const { payload } = await jwtVerify(authorization.slice(7), createLocalJWKSet({ keys: [jwk] }), { issuer, audience: 'authenticated' });
      return users.get(String(payload.sub)) ?? null;
    } catch {
      return null;
    }
  }

  const findByEmail = (email: string) => [...users.values()].find((u) => u.email === email.toLowerCase());

  function register(app: FastifyInstance): void {
    // supabase-js sends some calls (e.g. logout) with a JSON content type and no body; GoTrue accepts that
    app.removeContentTypeParser('application/json');
    app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
      if (body === '') return done(null, {});
      try {
        done(null, JSON.parse(body as string));
      } catch (err) {
        (err as { statusCode?: number }).statusCode = 400;
        done(err as Error, undefined);
      }
    });
    app.post<{ Body: { email?: string; password?: string; data?: Record<string, unknown> } }>('/auth/v1/signup', async (req, reply) => {
      const email = String(req.body?.email ?? '').toLowerCase().trim();
      const password = String(req.body?.password ?? '');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(reply, 400, 'validation_failed', 'Unable to validate email address: invalid format');
      if (password.length < 6) return fail(reply, 422, 'weak_password', 'Password should be at least 6 characters.');
      if (findByEmail(email)) return fail(reply, 422, 'user_already_exists', 'User already registered');
      const u: FakeUser = { id: randomUUID(), email, password, createdAt: new Date().toISOString(), meta: req.body?.data ?? {}, providers: ['email'] };
      users.set(u.id, u);
      return session(u);
    });

    app.post<{ Querystring: { grant_type?: string }; Body: { email?: string; password?: string; refresh_token?: string; auth_code?: string; code_verifier?: string } }>('/auth/v1/token', async (req, reply) => {
      if (req.query.grant_type === 'password') {
        const u = findByEmail(String(req.body?.email ?? ''));
        if (!u || !u.providers.includes('email') || u.password !== req.body?.password) return fail(reply, 400, 'invalid_credentials', 'Invalid login credentials');
        return session(u);
      }
      if (req.query.grant_type === 'pkce') {
        // the app proves it started this sign-in: the verifier hashes to the challenge it sent first
        const pending = codes.get(String(req.body?.auth_code ?? ''));
        codes.delete(String(req.body?.auth_code ?? ''));
        const verifier = String(req.body?.code_verifier ?? '');
        const hashed = pending?.method === 'plain' ? verifier : createHash('sha256').update(verifier).digest('base64url');
        const u = pending && Date.now() - pending.at < CODE_TTL_MS && hashed === pending.challenge ? users.get(pending.userId) : undefined;
        if (!u) return fail(reply, 400, 'flow_state_not_found', 'invalid flow state, no valid flow state found');
        return session(u);
      }
      if (req.query.grant_type === 'refresh_token') {
        const id = refresh.get(String(req.body?.refresh_token ?? ''));
        const u = id ? users.get(id) : undefined;
        if (!u) return fail(reply, 400, 'refresh_token_not_found', 'Invalid Refresh Token');
        return session(u);
      }
      return fail(reply, 400, 'unsupported_grant_type', 'Unsupported grant type');
    });

    app.get('/auth/v1/user', async (req, reply) => {
      const u = await bearerUser(req.headers.authorization);
      return u ? userJson(u) : fail(reply, 401, 'bad_jwt', 'invalid JWT');
    });

    app.put<{ Body: { password?: string; data?: Record<string, unknown> } }>('/auth/v1/user', async (req, reply) => {
      const u = await bearerUser(req.headers.authorization);
      if (!u) return fail(reply, 401, 'bad_jwt', 'invalid JWT');
      if (req.body?.password) u.password = req.body.password;
      if (req.body?.data) u.meta = { ...u.meta, ...req.body.data };
      return userJson(u);
    });

    app.post('/auth/v1/logout', async (_req, reply) => reply.code(204).send());
    app.get('/auth/v1/settings', async () => ({ external: { email: true, google: true, apple: true } }));
    app.post('/auth/v1/recover', async () => ({}));

    // Google / Apple: the real page comes from the provider; here the test types an email and continues
    app.get<{ Querystring: Record<string, string | undefined> }>('/auth/v1/authorize', async (req, reply) => {
      const q = req.query;
      const provider = String(q.provider ?? '').replace(/[^a-z]/g, '');
      const hidden = ['provider', 'redirect_to', 'code_challenge', 'code_challenge_method']
        .map((k) => `<input type="hidden" name="${k}" value="${escapeHtml(String(q[k] ?? ''))}">`)
        .join('');
      return reply
        .type('text/html')
        .send(
          `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${provider} sign-in (test stand-in)</title>` +
            `<p data-provider="${provider}">The real page comes from the owner's Supabase project.</p>` +
            `<form action="/auth/v1/fake-approve" method="get">${hidden}<input name="email" type="email" required data-testid="fake-email">` +
            `<button data-testid="fake-continue">Continue</button></form>`,
        );
    });

    app.get<{ Querystring: Record<string, string | undefined> }>('/auth/v1/fake-approve', async (req, reply) => {
      const q = req.query;
      const provider = q.provider === 'apple' ? 'apple' : 'google';
      const email = String(q.email ?? '').toLowerCase().trim();
      const to = String(q.redirect_to ?? '');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !to || !q.code_challenge) return fail(reply, 400, 'validation_failed', 'email, redirect_to and code_challenge are needed');
      let u = findByEmail(email);
      if (!u) {
        u = { id: randomUUID(), email, password: '', createdAt: new Date().toISOString(), meta: {}, providers: [provider] };
        users.set(u.id, u);
      } else if (!u.providers.includes(provider)) u.providers.push(provider);
      const code = randomUUID();
      codes.set(code, { userId: u.id, challenge: q.code_challenge, method: q.code_challenge_method === 'plain' ? 'plain' : 's256', at: Date.now() });
      const back = new URL(to);
      back.searchParams.set('code', code);
      return reply.redirect(back.toString(), 303);
    });

    app.get('/auth/v1/.well-known/jwks.json', async () => ({ keys: [jwk] }));

    app.delete<{ Params: { id: string } }>('/auth/v1/admin/users/:id', async (req, reply) => {
      users.delete(req.params.id);
      for (const [rt, id] of refresh) if (id === req.params.id) refresh.delete(rt);
      return reply.code(200).send({});
    });
  }

  return {
    register,
    /** The game server checks fake-auth tokens with the same code it uses for the real project. */
    verifier: new SupabaseVerifier({ url: base, jwks: createLocalJWKSet({ keys: [jwk] }) }),
    admin: new SupabaseAdmin(base, 'fake-service-role-key'),
  };
}
