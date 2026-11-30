/**
 * Smoke test: boots the real server in-process, creates a room over sockets,
 * fills 3 bots and plays a complete match with one scripted human client.
 *   pnpm --filter @l400/server smoke
 */
import { FAST, startServer, TestClient } from '../test/socketHarness';

const t0 = Date.now();
const { server, url, repo } = await startServer(FAST);
const human = await TestClient.create(url, 'Smoke');
const { code, inviteUrl } = await human.ok<{ code: string; inviteUrl: string }>('room:create');
await human.ok('room:fillBots');
human.autoPlay = true;
await human.ok('room:start');
await human.waitFor(() => human.room?.status === 'finished', 300_000, 'match end');
const view = human.game!.view;
const room = server.manager.get(code)!;
await room.flush();
const rec = repo.matches.get(room.matchId!)!;
console.log(
  JSON.stringify(
    {
      room: code,
      inviteUrl,
      rounds: view.history.length,
      decisiveRounds: view.decisiveRoundsPlayed,
      scores: view.scores,
      teamScores: view.teamScores,
      result: view.result,
      eventsStored: rec.events.length,
      leaks: human.leaks.length,
      rejectedActions: human.actionErrors.length,
      ms: Date.now() - t0,
    },
    null,
    2,
  ),
);
human.disconnect();
await server.close();
process.exit(human.leaks.length || human.actionErrors.length ? 1 : 0);
