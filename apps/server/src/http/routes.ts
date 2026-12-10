import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { GuestLoginSchema, type GuestLoginResponse, RoomCodeSchema, type RoomPreview } from '@l400/shared';
import type { TokenService } from '../auth/tokens';
import type { Store } from '../db/repository';
import type { RoomManager } from '../rooms/RoomManager';

export function registerRoutes(
  app: FastifyInstance,
  deps: { tokens: TokenService; repo: Store; manager: RoomManager; startedAt: number },
): void {
  app.get('/health', async () => ({
    ok: true,
    rooms: deps.manager.size,
    uptimeSec: Math.round((Date.now() - deps.startedAt) / 1000),
  }));

  /** Guest login (D4). Email / Google / Apple arrive in Phase 5. */
  app.post(
    '/auth/guest',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply): Promise<GuestLoginResponse | { error: { code: string; message: string } }> => {
      const body = GuestLoginSchema.safeParse(req.body ?? {});
      if (!body.success) {
        reply.code(400);
        return { error: { code: 'BAD_REQUEST', message: body.error.issues.map((i) => i.message).join('; ') } };
      }
      const user = { id: randomUUID(), displayName: body.data.displayName, isGuest: true as const };
      try {
        await deps.repo.upsertUser(user);
      } catch (err) {
        req.log.error({ err }, 'could not persist guest user'); // login still works; FK is repaired at match start
      }
      return { token: await deps.tokens.issue(user), user };
    },
  );

  /** Public lobby preview for invite links — no hidden information. */
  app.get<{ Params: { code: string } }>(
    '/rooms/:code',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (req, reply): Promise<RoomPreview | { error: { code: string; message: string } }> => {
      const code = RoomCodeSchema.safeParse(req.params.code);
      const room = code.success ? deps.manager.get(code.data) : undefined;
      if (!room) {
        reply.code(404);
        return { error: { code: 'ROOM_NOT_FOUND', message: 'Room not found' } };
      }
      const snap = room.snapshotFor('');
      const owner = snap.seats.find((s) => s.occupant.kind === 'human' && s.occupant.userId === room.ownerUserId);
      return {
        code: room.code,
        status: room.status,
        locked: room.locked,
        ownerName: owner && owner.occupant.kind === 'human' ? owner.occupant.displayName : '',
        seats: snap.seats.map((s) =>
          s.occupant.kind === 'human' ? { kind: 'human', displayName: s.occupant.displayName, avatar: s.occupant.avatar, userId: s.occupant.userId } : s.occupant,
        ),
      };
    },
  );
}
