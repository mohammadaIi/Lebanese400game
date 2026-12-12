/**
 * Phase 5a — accounts and profiles over HTTP (D29–D33).
 *
 * Security:
 * - Every /me route needs the game session token (`Authorization: Bearer …`);
 *   who the player is always comes from that token, never from the body.
 * - Public profiles show only public fields (no email, no login ids).
 * - Photos are type-checked by their bytes, size-limited, and served with
 *   `nosniff` and a sandboxing CSP.
 * - Settings (D41–D43) are the caller's own; guests may change only the
 *   notifications that apply to them.
 */
import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  type AccountSettings,
  achievementsView,
  applySettingsPatch,
  checkUsername,
  DisplayNameSchema,
  type Me,
  PHOTO_MAX_BYTES,
  PHOTO_TYPES,
  guestMayChange,
  type PublicProfile,
  type SessionResponse,
  SessionRequestSchema,
  SettingsPatchSchema,
  UpdateMeSchema,
  UserIdSchema,
  usernameKey,
} from '@l400/shared';
import type { SupabaseAdmin, SupabaseVerifier } from '../auth/supabase';
import type { AuthUser, TokenService } from '../auth/tokens';
import type { AccountRecord, Store } from '../db/repository';
import type { RankingService } from '../rankings/RankingService';
import type { SocialHub } from '../social/SocialHub';
import { HttpError } from './errors';
import { callerOf } from './session';
import { publicUser } from './views';

export interface AccountDeps {
  tokens: TokenService;
  verifier: SupabaseVerifier;
  admin: SupabaseAdmin | null;
  repo: Store;
  /** Phase 5b: welcome notification, friends told about new names, pictures and deleted accounts; 5d: new settings. */
  social?: Pick<SocialHub, 'accountCreated' | 'profileChanged' | 'relatedTo' | 'accountDeleted' | 'settingsChanged'>;
  /** Phase 5c: a player's rank on each board (D38); 5d: boards rebuilt when someone hides from them (D42). */
  rankings: Pick<RankingService, 'ranksOf' | 'settingsChanged'>;
}

/**
 * One settings change at a time per player, so two quick changes never undo each other.
 * Single process, like the rooms — several servers would share this through Redis (Phase 8).
 */
function serialPerKey() {
  const tails = new Map<string, Promise<unknown>>();
  return <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const run = (tails.get(key) ?? Promise.resolve()).then(fn);
    const tail = run.catch(() => {});
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return run;
  };
}

function me(u: AccountRecord, email: string | null = null): Me {
  return { ...publicUser(u), email };
}

/** Image type from the first bytes — never trust the declared content type alone. */
export function sniffImage(b: Buffer): (typeof PHOTO_TYPES)[number] | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function registerAccountRoutes(app: FastifyInstance, deps: AccountDeps): void {
  const { tokens, verifier, admin, repo, social, rankings } = deps;

  app.addContentTypeParser([...PHOTO_TYPES], { parseAs: 'buffer', bodyLimit: 256 * 1024 }, (_req, body, done) => done(null, body));

  const caller = (req: FastifyRequest): Promise<AuthUser> => callerOf(tokens, req);

  /** The caller's record; a guest whose login was never stored gets one now. */
  async function record(u: AuthUser): Promise<AccountRecord> {
    const found = await repo.getUser(u.id);
    if (found && !found.deleted) return found;
    if (found?.deleted || !u.isGuest) throw new HttpError(401, 'UNAUTHENTICATED', 'Account not found — sign in again');
    await repo.upsertUser({ id: u.id, displayName: u.displayName, isGuest: true });
    return (await repo.getUser(u.id)) as AccountRecord;
  }

  const issue = (u: AccountRecord) => tokens.issue({ id: u.id, displayName: u.username ?? u.displayName, isGuest: u.isGuest, avatar: u.avatar });

  // ---- sign in with Supabase (D29), the guest becomes the account (D30)
  app.post('/auth/session', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req): Promise<SessionResponse> => {
    const body = SessionRequestSchema.safeParse(req.body ?? {});
    if (!body.success) throw new HttpError(400, 'BAD_REQUEST', 'Invalid request');
    if (!verifier.enabled) throw new HttpError(503, 'ACCOUNTS_DISABLED', 'Accounts are not available yet');
    let identity;
    try {
      identity = await verifier.verify(body.data.accessToken);
    } catch {
      throw new HttpError(401, 'UNAUTHENTICATED', 'Sign-in could not be verified');
    }
    let u = await repo.findByAuthId(identity.authId);
    if (!u && body.data.guestToken) {
      const guest = await tokens.verify(body.data.guestToken).catch(() => null);
      if (guest?.isGuest && (await repo.linkGuest(guest.id, identity.authId))) {
        u = await repo.getUser(guest.id);
        if (u) social?.accountCreated(u.id, true); // D37 welcome: the guest's progress came along
      }
    }
    if (!u) {
      const raw = identity.name ?? identity.email?.split('@')[0] ?? '';
      const named = DisplayNameSchema.safeParse(raw.slice(0, 20));
      u = await repo.createAccount({ id: randomUUID(), authId: identity.authId, displayName: named.success ? named.data : 'Player' });
      social?.accountCreated(u.id, false);
    }
    return { token: await issue(u), user: me(u, identity.email), needsUsername: !u.username };
  });

  /**
   * A profile: public fields, numbers (D40), latest matches, badges (D39) and ranks (D38) — none for
   * guests, who are not ranked, or for players hidden from the rankings (D42) — and whether they take
   * friend requests (D42).
   */
  async function profileOf(u: AccountRecord, recent: number): Promise<PublicProfile> {
    const listed = !u.isGuest && !!u.username;
    const settings = listed ? await repo.getSettings(u.id) : null;
    const [stats, history, stored, facts, ranks] = await Promise.all([
      repo.stats(u.id),
      repo.history(u.id, { limit: recent }),
      repo.achievements(u.id),
      repo.achievementFacts(u.id),
      settings?.privacy.rankings ? rankings.ranksOf(u.id) : null,
    ]);
    return {
      user: publicUser(u),
      stats,
      recent: history,
      achievements: achievementsView(stored, facts),
      ranks,
      acceptsRequests: settings?.privacy.friendRequests ?? false,
    };
  }

  // ---- my own profile
  app.get('/me', async (req): Promise<Me> => me(await record(await caller(req))));

  app.get('/me/profile', async (req): Promise<PublicProfile> => profileOf(await record(await caller(req)), 5));

  app.get<{ Querystring: { before?: string; limit?: string } }>('/me/matches', async (req) => {
    const u = await record(await caller(req));
    return repo.history(u.id, page(req.query));
  });

  app.patch('/me', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const u = await record(await caller(req));
    const body = UpdateMeSchema.safeParse(req.body ?? {});
    if (!body.success) {
      const badName = body.error.issues.some((i) => i.path[0] === 'username');
      throw new HttpError(400, badName ? 'USERNAME_INVALID' : 'BAD_REQUEST', badName ? 'Invalid username' : 'Invalid request');
    }
    if (body.data.username !== undefined) {
      if (u.isGuest) throw new HttpError(403, 'GUEST_NOT_ALLOWED', 'Create an account to choose a username');
      const check = checkUsername(body.data.username);
      if (!check.ok) throw new HttpError(400, 'USERNAME_INVALID', check.problem);
      if (!(await repo.setUsername(u.id, check.username, check.key))) throw new HttpError(409, 'USERNAME_TAKEN', 'That name is taken');
    }
    if (body.data.avatar !== undefined) await repo.setAvatar(u.id, body.data.avatar);
    const fresh = (await repo.getUser(u.id)) as AccountRecord;
    if (!fresh.isGuest) void social?.profileChanged(u.id); // friends' lists show the new name or picture
    return { token: await issue(fresh), user: me(fresh) };
  });

  // ---- notification and privacy settings (D41–D43): saved with the player, enforced by the server
  const serial = serialPerKey();

  app.get('/me/settings', async (req): Promise<AccountSettings> => repo.getSettings((await record(await caller(req))).id));

  app.patch('/me/settings', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req): Promise<AccountSettings> => {
    const u = await record(await caller(req));
    const patch = SettingsPatchSchema.safeParse(req.body ?? {});
    if (!patch.success) throw new HttpError(400, 'BAD_REQUEST', 'Invalid settings');
    // no friends or ranks without an account and a username: only the notifications that apply
    if ((u.isGuest || !u.username) && !guestMayChange(patch.data)) throw new HttpError(403, 'GUEST_NOT_ALLOWED', 'Create an account to change these settings');
    return serial(u.id, async () => {
      const before = await repo.getSettings(u.id);
      const after = applySettingsPatch(before, patch.data);
      await repo.saveSettings(u.id, after, new Date());
      social?.settingsChanged(u.id, after);
      if (before.privacy.rankings !== after.privacy.rankings) rankings.settingsChanged();
      return after;
    });
  });

  // ---- photo (accounts only, D33)
  app.put('/me/photo', { bodyLimit: 256 * 1024, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = await record(await caller(req));
    if (u.isGuest) throw new HttpError(403, 'GUEST_NOT_ALLOWED', 'Create an account to upload a photo');
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0 || body.length > PHOTO_MAX_BYTES) throw new HttpError(400, 'PHOTO_INVALID', 'Photo too large or empty');
    const type = sniffImage(body);
    if (!type || type !== req.headers['content-type']) throw new HttpError(400, 'PHOTO_INVALID', 'Only JPEG, PNG or WebP');
    const version = await repo.savePhoto(u.id, type, body);
    await repo.setAvatar(u.id, `photo:${version}`);
    const fresh = (await repo.getUser(u.id)) as AccountRecord;
    void social?.profileChanged(u.id);
    return { token: await issue(fresh), user: me(fresh) };
  });

  app.get<{ Params: { userId: string } }>('/photos/:userId', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, async (req, reply: FastifyReply) => {
    const id = UserIdSchema.safeParse(req.params.userId);
    const photo = id.success ? await repo.getPhoto(id.data) : null;
    if (!photo) throw new HttpError(404, 'NOT_FOUND', 'No photo');
    return reply
      .header('content-type', photo.contentType)
      .header('cache-control', 'public, max-age=31536000, immutable') // links carry ?v=<version>
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox")
      .header('cross-origin-resource-policy', 'cross-origin')
      .send(photo.bytes);
  });

  // ---- delete account (needed for the app stores, D33)
  app.delete('/me', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req, reply) => {
    const u = await record(await caller(req));
    if (u.isGuest) throw new HttpError(403, 'GUEST_NOT_ALLOWED', 'Guests have no account to delete');
    const related = social ? await social.relatedTo(u.id) : [];
    await repo.deleteAccount(u.id);
    social?.accountDeleted(u.id, related);
    if (admin && u.authId) {
      try {
        await admin.deleteUser(u.authId);
      } catch (err) {
        req.log.error({ err }, 'could not delete the Supabase login'); // the profile is gone either way
      }
    }
    return reply.code(204).send();
  });

  // ---- public profiles: nothing private (brief §12.2)
  async function byUsername(name: string): Promise<AccountRecord> {
    const u = name.length <= 60 ? await repo.findByUsernameKey(usernameKey(decodeURIComponent(name))) : null;
    if (!u || u.deleted) throw new HttpError(404, 'NOT_FOUND', 'No such player');
    return u;
  }

  app.get<{ Params: { username: string } }>('/users/:username', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req): Promise<PublicProfile> =>
    profileOf(await byUsername(req.params.username), 10),
  );

  app.get<{ Params: { username: string }; Querystring: { before?: string; limit?: string } }>(
    '/users/:username/matches',
    { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
    async (req) => {
      const u = await byUsername(req.params.username);
      return repo.history(u.id, page(req.query));
    },
  );
}

function page(q: { before?: string; limit?: string }): { before?: Date; limit: number } {
  const limit = Math.min(50, Math.max(1, Number(q.limit) || 20));
  const before = q.before ? new Date(q.before) : undefined;
  if (before && Number.isNaN(before.getTime())) throw new HttpError(400, 'BAD_REQUEST', 'Invalid date');
  return { before, limit };
}
