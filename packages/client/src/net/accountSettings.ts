/**
 * Phase 5d — my notification and privacy settings (D41–D43).
 *
 * The server keeps them (they follow the player to every device) and enforces
 * them; this is the app's copy. A change shows at once and is put back if the
 * server refuses it. Language, sound, music, graphics and animation are device
 * settings and stay in `store.ts`.
 */
import { type AccountSettings, applySettingsPatch, type NotifySwitch, type PrivacySwitch, type SettingsPatch } from '@l400/shared';
import { create } from 'zustand';
import { api } from './api';
import { useApp } from './store';

interface SettingsState {
  /** Null until loaded (and while signed out). */
  settings: AccountSettings | null;
}

export const useAccountSettings = create<SettingsState>(() => ({ settings: null }));

/** Changes still on their way to the server: until they are answered, their answers win over older news. */
let pending = 0;
/** Bumped on every load and sign-out, so a slow answer for an older session is ignored. */
let generation = 0;

/** The same switches as `patch`, set back to what they were in `before`. */
function undo(patch: SettingsPatch, before: AccountSettings): SettingsPatch {
  const notify: Partial<Record<NotifySwitch, boolean>> = {};
  const privacy: Partial<Record<PrivacySwitch, boolean>> = {};
  for (const k of Object.keys(patch.notify ?? {}) as NotifySwitch[]) notify[k] = before.notify[k];
  for (const k of Object.keys(patch.privacy ?? {}) as PrivacySwitch[]) privacy[k] = before.privacy[k];
  return { notify, privacy };
}

export const accountSettings = {
  async load(): Promise<void> {
    if (!useApp.getState().session) return;
    const gen = ++generation;
    try {
      const s = await api.settings();
      if (gen === generation && pending === 0) useAccountSettings.setState({ settings: s });
    } catch {
      /* keep what we have */
    }
  },

  /** Shown at once; put back (and the error thrown for a toast) if the server refuses it. */
  async change(patch: SettingsPatch): Promise<void> {
    const before = useAccountSettings.getState().settings;
    if (!before) return;
    const gen = generation;
    useAccountSettings.setState({ settings: applySettingsPatch(before, patch) });
    pending += 1;
    try {
      const saved = await api.updateSettings(patch);
      pending -= 1;
      if (gen === generation && pending === 0) useAccountSettings.setState({ settings: saved });
    } catch (err) {
      pending -= 1;
      if (gen === generation) useAccountSettings.setState((s) => ({ settings: s.settings && applySettingsPatch(s.settings, undo(patch, before)) }));
      throw err;
    }
  },

  /** `me:settings` — changed on another device (or this one; then the answer above settles it). */
  received(s: AccountSettings): void {
    if (pending === 0) useAccountSettings.setState({ settings: s });
  },
};

// Signed out, or someone else signed in: forget them; the next connection loads the new player's.
useApp.subscribe((s, prev) => {
  if (s.session?.user.id === prev.session?.user.id) return;
  generation += 1;
  pending = 0;
  useAccountSettings.setState({ settings: null });
});
