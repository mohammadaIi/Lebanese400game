/**
 * D61 — the free server sleeps after 15 minutes without players and takes about a minute to wake (D59).
 * At start-up each app knocks on it at once, so it wakes while the player types a name. If it takes
 * more than a few seconds, the connection banner says the server is starting.
 */
import { serverUrl } from '../config';
import { useApp } from './store';

const SLOW_MS = 3_000;
const GIVE_UP_MS = 120_000;

let started: Promise<void> | null = null;

export function wakeServer(): Promise<void> {
  if (!started) {
    started = (async () => {
      const slow = setTimeout(() => useApp.setState({ waking: true }), SLOW_MS);
      try {
        await fetch(`${serverUrl()}/health`, { signal: AbortSignal.timeout(GIVE_UP_MS) });
      } catch {
        /* offline or no answer: the socket's own banner takes over */
      } finally {
        clearTimeout(slow);
        useApp.setState({ waking: false });
      }
    })();
  }
  return started;
}
