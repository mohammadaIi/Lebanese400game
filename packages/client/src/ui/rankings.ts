/** Phase 5c — loading a rankings board (D38), shared by the web's and the phone apps' rankings pages and dashboard card. */
import type { Leaderboard, RankPeriod, RankScope } from '@l400/shared';
import { useEffect, useState } from 'react';
import { useAccountSettings } from '../net/accountSettings';
import { api } from '../net/api';
import { useApp } from '../net/store';

/** Medals for the top three. */
export const MEDAL = ['🥇', '🥈', '🥉'];

/** Load a board; null while loading, 'failed' when the server did not answer. Change `attempt` to try again. */
export function useBoard(period: RankPeriod, scope: RankScope, attempt = 0): Leaderboard | null | 'failed' {
  const token = useApp((s) => s.session?.token);
  // D42: hiding from (or showing in) the rankings changes the boards at once
  const visible = useAccountSettings((s) => s.settings?.privacy.rankings ?? true);
  const [board, setBoard] = useState<Leaderboard | null | 'failed'>(null);
  useEffect(() => {
    let live = true;
    // a retry shows the loading rows; a board being refreshed stays until the new one comes (another tab's never shows, below)
    setBoard((b) => (b === 'failed' ? null : b));
    api
      .leaderboard(period, scope)
      .then((b) => {
        if (live) setBoard(b);
      })
      .catch(() => {
        if (live) setBoard('failed');
      });
    return () => {
      live = false;
    };
  }, [period, scope, attempt, token, visible]);
  // right after switching tabs (before the effect runs) the previous tab's board is still here: never show it as this one
  if (board && board !== 'failed' && (board.period !== period || board.scope !== scope)) return null;
  return board;
}
