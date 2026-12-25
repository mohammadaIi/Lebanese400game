/** Game-screen helpers shared by the web HUD and the phone apps' HUD. */
import type { Seat } from '@l400/engine';
import type { RoomSnapshot, TurnTimer } from '@l400/shared';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type SignInProviders, signInProviders } from '../net/auth';
import { client, RequestError } from '../net/client';
import { push, type PushPermission } from '../net/push';
import { toast, useApp } from '../net/store';
import { errorText } from './text';

/** The current time, refreshed every `ms`. */
export function useNow(ms = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** Seconds left on the server timer (corrected for clock offset). */
export function secondsLeft(timer: TurnTimer | null, now: number, offset: number): { left: number; total: number } | null {
  if (!timer) return null;
  const serverNow = now + offset;
  const total = (timer.deadline - timer.startsAt) / 1000;
  const left = Math.max(0, Math.min(total, (timer.deadline - Math.max(serverNow, timer.startsAt)) / 1000));
  return { left, total };
}

export function seatName(room: RoomSnapshot, seat: Seat): string {
  const o = room.seats[seat]?.occupant;
  if (!o || o.kind === 'empty') return '—';
  return o.kind === 'bot' ? o.name : o.displayName;
}

/** How far the server clock is ahead of this device (ms). */
export function useClockOffset(): number {
  return useApp((s) => s.clockOffset);
}

/** Send a socket request; a refusal becomes an error toast (and `undefined`). */
export function useAct() {
  const { t } = useTranslation();
  return async (event: string, payload: unknown = {}) => {
    try {
      return await client.request(event, payload);
    } catch (err) {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined, err instanceof Error ? err.message : undefined), 'error');
      return undefined;
    }
  };
}

/** Run an action with a busy flag; errors become a toast. */
export function useBusy(): [boolean, (fn: () => Promise<unknown>) => Promise<void>] {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return [
    busy,
    async (fn) => {
      setBusy(true);
      try {
        await fn();
      } catch (err) {
        toast(errorText(t, err instanceof RequestError ? err.error.code : undefined), 'error');
      } finally {
        setBusy(false);
      }
    },
  ];
}

/**
 * D53 — the "notifications on this device" switch, for the web's and the apps' Settings:
 * whether this device can get push at all, whether the player blocked it in the phone's
 * or browser's own settings, and switching it on (which may ask) or off.
 */
export function usePushSwitch(): {
  ready: boolean;
  available: boolean;
  blocked: boolean;
  on: boolean;
  busy: boolean;
  set: (on: boolean) => Promise<void>;
  refresh: () => Promise<void>;
} {
  const wanted = useApp((s) => s.settings.push === 'on');
  const [state, setState] = useState<{ available: boolean; permission: PushPermission } | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    const [available, permission] = await Promise.all([push.available(), push.permission()]);
    setState({ available, permission });
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const set = async (on: boolean) => {
    setBusy(true);
    try {
      if (on) await push.enable();
      else await push.disable();
    } finally {
      setBusy(false);
      await refresh();
    }
  };
  return {
    ready: state !== null,
    available: state?.available ?? false,
    blocked: state?.permission === 'denied',
    on: wanted && state?.permission === 'granted',
    busy,
    set,
    refresh,
  };
}

/** D61 — which sign-in buttons to show: those switched on in the owner's Supabase project (both until known). */
export function useSignInProviders(): SignInProviders {
  const [value, setValue] = useState<SignInProviders>({ google: true, apple: true });
  useEffect(() => {
    let live = true;
    void signInProviders().then((p) => live && setValue(p));
    return () => {
      live = false;
    };
  }, []);
  return value;
}
