/**
 * Phase 6c — devices that want push notifications (D53).
 *
 * - GET /push/config: the server's public Web Push key (browsers need it to subscribe).
 * - PUT /me/push: this phone or browser wants the signed-in player's notifications
 *   (accounts and guests; registering a device again moves it to whoever is signed in there).
 * - DELETE /me/push: it no longer does (signed out, or switched off on this device).
 * Who the player is always comes from the session token. Browsers may only name a known
 * push service, so the server never sends anywhere else.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { PUSH_DEVICES_PER_PLAYER, type PushConfig, PushRegisterSchema, pushTokenOf, PushUnregisterSchema } from '@l400/shared';
import type { TokenService } from '../auth/tokens';
import type { Store } from '../db/repository';
import { isWebPushEndpoint } from '../push/PushService';
import { HttpError } from './errors';
import { callerOf } from './session';

export interface PushRouteDeps {
  tokens: TokenService;
  repo: Store;
  webPushKey: string | null;
  /** Tests and development: browser push to this computer. */
  allowLocalEndpoints: boolean;
}

export function registerPushRoutes(app: FastifyInstance, deps: PushRouteDeps): void {
  const { tokens, repo } = deps;

  app.get('/push/config', async (): Promise<PushConfig> => ({ webPushKey: deps.webPushKey }));

  app.put('/me/push', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply: FastifyReply) => {
    const who = await callerOf(tokens, req);
    const parsed = PushRegisterSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'BAD_REQUEST', 'Not a push registration');
    const r = parsed.data;
    if (r.kind === 'web') {
      if (!deps.webPushKey) throw new HttpError(409, 'PUSH_OFF', 'This server has no browser push');
      if (!isWebPushEndpoint(r.endpoint, deps.allowLocalEndpoints)) throw new HttpError(400, 'BAD_REQUEST', 'Unknown push service');
    }
    const u = await repo.getUser(who.id);
    if (u?.deleted || (!u && !who.isGuest)) throw new HttpError(401, 'UNAUTHENTICATED', 'Account not found — sign in again');
    if (!u) await repo.upsertUser({ id: who.id, displayName: who.displayName, isGuest: true }); // a guest who has not played yet
    await repo.savePushDevice(
      {
        token: pushTokenOf(r),
        userId: who.id,
        kind: r.kind,
        platform: r.kind === 'web' ? 'web' : r.platform,
        keys: r.kind === 'web' ? r.keys : null,
        lang: r.lang,
        updatedAt: new Date(),
      },
      PUSH_DEVICES_PER_PLAYER,
    );
    return reply.code(204).send();
  });

  app.delete('/me/push', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply: FastifyReply) => {
    const who = await callerOf(tokens, req);
    const parsed = PushUnregisterSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'BAD_REQUEST', 'Which device?');
    await repo.removePushDevice(parsed.data.token, who.id);
    return reply.code(204).send();
  });
}
