import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DrizzleMatchRepository } from '../src/db/drizzleRepository';
import { lobbyWith, playToEnd, setup } from './roomHelpers';
import { pgliteDb } from './pgliteDb';

let env: Awaited<ReturnType<typeof pgliteDb>>;
beforeAll(async () => {
  env = await pgliteDb();
}, 60_000);
afterAll(async () => {
  await env?.close();
});

describe('Postgres persistence (PGlite)', () => {
  it('stores users, the match, players, every round and the full event log', async () => {
    const repo = new DrizzleMatchRepository(env.db);
    const ctx = setup();
    ctx.deps.repo = repo;
    const { room, humans } = lobbyWith(ctx, 1); // 2 humans + 2 bots
    await repo.upsertUser({ id: humans[0]!.id, displayName: humans[0]!.displayName, isGuest: true });
    room.start(humans[0]!.id);
    playToEnd(ctx, room, humans);
    await room.flush();

    const q = (sql: string, params: unknown[] = []) => env.client.query<Record<string, unknown>>(sql, params);
    const match = (await q('select * from matches where id = $1', [room.matchId])).rows[0]!;
    expect(match.status).toBe('completed');
    expect(match.final_scores).toEqual(room.match!.scores);
    expect(match.rounds_played).toBe(room.match!.history.length);
    const result = room.match!.result!;
    expect(match.outcome).toBe(result.outcome);

    const players = (await q('select * from match_players where match_id = $1 order by seat', [room.matchId])).rows;
    expect(players.map((p) => p.is_bot)).toEqual([false, false, true, true]);
    expect(players.map((p) => p.final_score)).toEqual(room.match!.scores);
    const made = players.reduce((a, p) => a + (p.bids_made as number) + (p.bids_broken as number), 0);
    expect(made).toBe(room.match!.history.length * 4);

    const rounds = (await q('select count(*)::int as n from round_results where match_id = $1', [room.matchId])).rows[0]!;
    expect(rounds.n).toBe(room.match!.history.length);

    const events = (await q('select type, payload from match_events where match_id = $1 order by seq, idx', [room.matchId])).rows;
    const dealt = events.find((e) => e.type === 'dealt')!;
    expect((dealt.payload as { hands: string[][] }).hands.flat()).toHaveLength(52); // audit log keeps the deal
    expect(events.at(-1)!.type).toBe('matchEnded');

    const users = (await q('select count(*)::int as n from users')).rows[0]!;
    expect(users.n).toBe(2);
  }, 60_000);

  it('records a player who left on purpose', async () => {
    const repo = new DrizzleMatchRepository(env.db);
    const ctx = setup();
    ctx.deps.repo = repo;
    const { room, owner, others } = lobbyWith(ctx, 1);
    room.start(owner.id);
    room.leave(others[0]!.id);
    await room.flush();
    const row = (await env.client.query<{ left_at: Date | null }>('select left_at from match_players where match_id = $1 and seat = 1', [room.matchId])).rows[0]!;
    expect(row.left_at).toBeInstanceOf(Date);
  });

  it('row level security is enabled on every table (Supabase API cannot read them)', async () => {
    const rows = (await env.client.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class where relname in ('users','matches','match_players','round_results','match_events')`,
    )).rows;
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
  });

  it('a failing database never stops the match', async () => {
    const ctx = setup();
    ctx.deps.repo = {
      upsertUser: async () => {},
      createMatch: async () => Promise.reject(new Error('db down')),
      appendEvents: async () => Promise.reject(new Error('db down')),
      saveRound: async () => Promise.reject(new Error('db down')),
      markPlayerLeft: async () => Promise.reject(new Error('db down')),
      finishMatch: async () => Promise.reject(new Error('db down')),
    };
    const errors: unknown[] = [];
    ctx.deps.log = { warn: () => {}, error: (o) => errors.push(o) };
    const { room, humans } = lobbyWith(ctx, 0);
    room.start(humans[0]!.id);
    playToEnd(ctx, room, humans);
    await room.flush();
    expect(room.status).toBe('finished');
    expect(errors.length).toBeGreaterThan(0);
  });
});
