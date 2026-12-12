# @l400/web — Lebanese 400 web client

React + three.js (via React Three Fiber) client for the 3D table, with Arabic (RTL) and English.

```bash
pnpm --filter @l400/server dev     # game server on :8080
pnpm --filter @l400/web dev        # http://localhost:5173
pnpm --filter @l400/web test       # unit tests (driver, layout, card faces)
pnpm --filter @l400/web e2e        # real Chromium end-to-end run (+ screenshots in e2e-output/)
```

Set `VITE_SERVER_URL` at build time when the server is not on the same host at port 8080. Accounts (Phase 5a) need
`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (public values — see `.env.example` and
[`docs/SETUP-ACCOUNTS.md`](../../docs/SETUP-ACCOUNTS.md)); without them the app offers guest play only.

## How it fits together

| Folder | Role |
|---|---|
| `net/` | Socket.IO client (typed requests, auto-rejoin after reconnect), zustand store, device settings (saved on the device) and account settings (`accountSettings.ts`: saved on the server, shown at once and put back if refused, D43) |
| `game/driver.ts` | Turns server snapshots into ordered animation steps (card flies → lands → trick sweeps). Fires each sound when its animation lands — the Ace of Hearts sound (D16) plays on landing for everyone. Unit-tested with virtual time |
| `table/` | 3D scene: Beirut café terrace (D18), code-drawn card atlas (D19/D20), camera-anchored hand, instanced card backs |
| `hud/` | Seat badges with countdown rings, bidding panel, scoreboards, tie decision, match end, spectator requests, video stickers (D26: 😊 tray, bubble beside the sender), the owner's 🔄 restart with its confirmation (D28), the 🔔 bell and pop-ups (D37), the badge grid (D39), the ⚙️ Settings window (`hud/settings.tsx`): General (language, sound, music, graphics, motion — this device) · Notifications (D41) · Privacy (D42) · Account (picture, username, sign-in email and method, change password, sign out, delete — D43) |
| `screens/` | Sign-in (email/password, Google, Apple, guest) · choose username · dashboard · profile `/u/:username` (ranks, stats, badges, history) · friends `/friends` · rankings `/rankings` (D38) · invite links `/join/CODE` and `/watch/CODE` (sign in, then straight back) · Lobby · Game |
| `audio/` | Web Audio engine: effects + sample-accurate music loop; unlocks on first tap |

Assets (sounds, music, stickers) come from the repo-level `assets/` folder (shared with the mobile apps later).
Sticker videos play muted; their sound goes through the game's audio engine, which phones have already
unlocked, so it is heard everywhere.

## Playing a card

My legal cards rise; the others are dimmed. Tap a card to select it (its name, e.g. "قص كبة", appears), tap
again (or double-click) to play it — or **swipe it up toward the table**: the card follows the finger, glows
gold once letting go will play it, and flies on to the table from there. Let go earlier, or slide sideways
or down, and it slides back into the hand (`table/gesture.ts` holds the thresholds). The dealer taps the
glowing deck to deal.
