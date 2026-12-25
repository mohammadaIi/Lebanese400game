# Lebanese 400

Online multiplayer version of the Lebanese card game **400** (trick-taking, hearts always trump),
played with an original UNO-styled 52-card deck. Targets: web, Android and iOS, with real-time
multiplayer, bots, spectators, friends and private rooms.

- The owner's original brief: [`docs/MASTER-PROMPT.txt`](docs/MASTER-PROMPT.txt)
- Rules and every owner decision: [`docs/DECISIONS.md`](docs/DECISIONS.md)
- Turning on accounts (Supabase, Google, Apple): [`docs/SETUP-ACCOUNTS.md`](docs/SETUP-ACCOUNTS.md)
- Phone apps: push, links that open the app, builds and costs: [`docs/SETUP-MOBILE.md`](docs/SETUP-MOBILE.md)
- Going live for free (Render, Cloudflare, Android APK on GitHub Releases, Telegram bot): [`docs/DEPLOY-FREE.md`](docs/DEPLOY-FREE.md)

| Desktop | Phone (Arabic) | Spectator (all hands) |
|---|---|---|
| ![Desktop table](docs/screenshots/table-desktop.jpg) | ![Phone, Arabic](docs/screenshots/table-phone-ar.jpg) | ![Spectator view](docs/screenshots/spectator.jpg) |

Video stickers with sound (D26) pop up beside the player who sent them:

![Stickers from all four players](docs/screenshots/stickers.jpg)

Accounts and profiles (Phase 5a, D29–D33): sign in or play as a guest, a dashboard with level, XP,
stats and recent matches, and a public profile with the player's photo or character:

| Sign in | Dashboard | Profile (Arabic) |
|---|---|---|
| ![Sign in](docs/screenshots/account-signin.jpg) | ![Dashboard](docs/screenshots/account-dashboard.jpg) | ![Profile, Arabic](docs/screenshots/account-profile-ar.jpg) |

Friends and notifications (Phase 5b, D34–D37): find players by username, friend requests, live status for
friends (online, in a room, in a match, watching — never the room code), invitations to play or to watch,
and a bell with live pop-ups:

| Request pop-up (Arabic) | Notifications (Arabic) | Friends (Arabic) |
|---|---|---|
| ![Friend request pop-up](docs/screenshots/friends-request-ar.jpg) | ![Notifications](docs/screenshots/friends-notifications-ar.jpg) | ![Friends page](docs/screenshots/friends-list-ar.jpg) |

![Inviting a friend from the lobby](docs/screenshots/friends-invite.jpg)

Rankings and achievements (Phase 5c, D38–D40): ranked wins this week (from Monday, Beirut time), this month and
of all time, for everyone or just friends; 20 badges with bronze · silver · gold tiers and progress bars, announced
by one pop-up per match; win streaks and bid success on every profile:

| Rankings | Badges (Arabic) | New badge pop-up |
|---|---|---|
| ![Rankings](docs/screenshots/rankings-desktop.jpg) | ![Badges, Arabic](docs/screenshots/achievements-ar.jpg) | ![Badge pop-up](docs/screenshots/badge-popup.jpg) |

Notification and privacy settings (Phase 5d, D41–D43): switch off any kind of notification or just the pop-ups;
appear offline to friends, stop new friend requests or invitations, or hide from the rankings. Saved with the player
on the server, so they apply on every device at once:

| Privacy (Arabic) | Notifications | Hidden from the rankings (Arabic) |
|---|---|---|
| ![Privacy settings, Arabic](docs/screenshots/settings-privacy-ar.jpg) | ![Notification settings](docs/screenshots/settings-notify.jpg) | ![Hidden from the rankings, Arabic](docs/screenshots/rankings-hidden-ar.jpg) |

Android and iPhone app (Phase 6a, D44–D48): one Expo / React Native app with the same 3D table, sounds and
stickers, playing in the same rooms as web players. Guests can create, join and watch rooms. The pictures are
from the app's browser preview, which the end-to-end checks drive; no real phone has been tested yet:

| Lobby (Arabic) | Match (Arabic) | Match end (Arabic) | Host restarted |
|---|---|---|---|
| ![App lobby, Arabic](docs/screenshots/app-lobby-ar.jpg) | ![App table, Arabic](docs/screenshots/app-table-ar.jpg) | ![App match end, Arabic](docs/screenshots/app-match-end-ar.jpg) | ![App after the host restarted](docs/screenshots/app-restart.jpg) |

Accounts and social in the app (Phase 6b, D49–D51): sign in with email, Google or Apple (Google and Apple open in
the phone's own sign-in sheet), a username, profile with photo or character, badges, friends with live status, the
bell with pop-ups, invitations both ways with web players, rankings, and the four Settings tabs — all on the same
accounts as the web. Again from the app's browser preview:

| Sign in (Arabic) | Profile and badges (Arabic) | Privacy settings (Arabic) |
|---|---|---|
| ![App sign in, Arabic](docs/screenshots/app-welcome-ar.jpg) | ![App profile and badges, Arabic](docs/screenshots/app-profile-ar.jpg) | ![App privacy settings, Arabic](docs/screenshots/app-settings-privacy-ar.jpg) |

| Friend request from a web player | Friends | Invited into a web player's room |
|---|---|---|
| ![App friend request pop-up, Arabic](docs/screenshots/app-friend-request-ar.jpg) | ![App friends, Arabic](docs/screenshots/app-friends-ar.jpg) | ![App seated in a web player's room, Arabic](docs/screenshots/app-invited-lobby-ar.jpg) |

Ready for the stores (Phase 6c, D52–D57):
- invitation links open the app when it is installed;
- push notifications reach phones and browsers when the game is not on screen, in the player's language;
- iPhones use Apple's own sign-in button;
- an icon and opening screen made from the card back;
- build profiles for test phones and the stores.

They go live with the owner's Expo, Firebase and Apple accounts and the domain ([docs/SETUP-MOBILE.md](docs/SETUP-MOBILE.md)).
Every end-to-end run seats a web player, an Android-sized and an iPhone-sized app at one table:

| App icon | Android-sized app (Arabic) | iPhone-sized app |
|---|---|---|
| ![App icon](docs/screenshots/app-icon.jpg) | ![Android-sized app at the table, Arabic](docs/screenshots/app-three-android-ar.jpg) | ![iPhone-sized app at the table](docs/screenshots/app-three-iphone.jpg) |

## Repository layout

```
packages/engine   Pure TypeScript rules engine (no I/O): deck, dealing, bidding, tricks,
                  scoring, match state machine, redacted views, strategic bot, simulator
packages/shared   Client/server protocol: zod schemas for every socket message + payload types
packages/client   Client core shared by the web and the phone apps: game flow, animations, stores,
                  texts (Arabic/English) and the 3D table (`.native` files for phones)
apps/server       Real-time game server (Fastify + Socket.IO + Postgres) — see apps/server/README.md
apps/web          Web client: 3D café-terrace table, lobby, invites, Arabic/English — see apps/web/README.md
apps/mobile       Android and iOS app (Expo / React Native), same table and server — see apps/mobile/README.md
assets/           Shared sounds, music and video stickers (Ace of Hearts clip, original generated audio,
                  owner-supplied sticker clips) — see assets/CREDITS.md
tools/audio/      Scripts that cut the Ace clip and synthesize the original sounds (`pnpm audio`)
tools/stickers/   Script that turns the owner's clips into sticker video + sound + thumbnail
tools/textures/   Saves the card and terrace pictures as images for the phone apps (`pnpm textures`)
tools/icons/      Makes the app icons, opening screen and web icons from the card back (`pnpm icons`)
docs/             decision register
```

## Engine at a glance

```ts
import { createMatch, applyAction, playerView, chooseBotAction } from '@l400/engine';

let state = createMatch({ firstDealer: 0 });            // room owner deals first
const r = applyAction(state, { type: 'deal', seat: 0 }, secureRng);
if (r.ok) state = r.state;                               // r.events → animations / audit log

const view = playerView(state, 1);                       // only seat 1's own cards
const action = chooseBotAction(view);                    // bot decides from its view only
```

- `applyAction` validates everything (phase, turn, ownership of the card, follow-suit, bid range)
  and returns a new state; it never mutates its input.
- Clients — including bots — only ever receive a `MatchView`. Other players' hands are `null`.
  Spectator views include all four hands.

## Development

```bash
pnpm install
pnpm test                          # all workspace tests
pnpm typecheck
pnpm dev:server                    # game server on :8080
pnpm dev:web                       # web app on :5173 (open it, enter a name, create a room, fill bots)
pnpm dev:mobile                    # phone app: scan the QR code with Expo Go (apps/mobile/README.md)
pnpm --filter @l400/server smoke   # full match over real sockets
pnpm e2e                           # full match through the real UI in headless Chromium
E2E_ONLY=stickers pnpm e2e         # just the checks whose name contains "stickers"
E2E_DEBUG=1 pnpm e2e               # also log each player step's time, the pages still open, the test players' choices
```

The end-to-end run draws the 3D table in software (no graphics card), so give it an otherwise idle
machine: a build running at the same time can slow the long matches past their time limits.
