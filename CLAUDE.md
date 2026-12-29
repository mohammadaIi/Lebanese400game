# Lebanese 400 — notes for Claude

An online multiplayer version of the Lebanese card game 400, for web, Android and iOS. The user is the
product owner and has the final say on rules, design and scope.

## Read first
- `docs/MASTER-PROMPT.txt` — the owner's original brief, word for word: phases 1–8, the rules and the policies.
- `docs/DECISIONS.md` — every owner decision so far (D1–D61) and the phase status table. Where the two
  differ, the decisions win. The next new decision is **D62**.
- `README.md` (overview and screenshots), `apps/mobile/README.md` (the phone app),
  `docs/SETUP-ACCOUNTS.md` (Supabase, Google, Apple), `docs/SETUP-MOBILE.md` (Expo, Firebase, push, links, builds),
  `docs/DEPLOY-FREE.md` (going live for free: Render, Cloudflare, GitHub Releases, Telegram).

## How the owner wants to work
- **Standing instruction (2026-12-10):** "From now on take the recommended decisions without asking me."
  - For open choices, take the recommended option and don't ask.
  - Record each one in `docs/DECISIONS.md`, marked *recommended default*, so the owner can review it.
- **Report these, never decide them:** creating accounts, keys, payments, domains, publishing to the stores.
- **Never claim the app is on Google Play or the App Store.** That needs the owner's accounts, signing,
  review and the actual publishing steps.
- **Rules from the brief that still hold:**
  - Never change an approved requirement without saying so, and never invent game or room rules.
  - The server is authoritative.
  - A normal player never sees another player's hand.
  - No secrets in frontend code.
  - Public profiles show no private account details.
  - Real native apps are required: a web app on the home screen (PWA) does not replace them.
    **Changed by the owner (D59, 2026-12-25): publish for free.** Android ships as a free APK download;
    iPhone players use the web or Telegram until the owner pays for the App Store.

## Where the project stands (2026-12-25)
- **Phases 1–5 done:**
  - rules engine and game server;
  - 3D web table with sounds and stickers;
  - accounts, friends, notifications, rankings, badges and settings.
- **Phase 6 (Android and iOS, `apps/mobile`, Expo / React Native):**
  - **6a done:** guests play the full 3D match (sounds, stickers, spectators, restart) in the same rooms
    as web players. An Android test APK was built once.
  - **6b done:** accounts and social in the app (D49–D51).
  - **6c done (D52–D57):**
    - invitation links that open the app (`packages/shared/src/appLinks.ts`, the web's `vite.siteFiles.ts`);
    - push to phones (Expo) and browsers (Web Push) when the game is not on screen (`apps/server/src/push`);
    - Apple's own button on iPhones;
    - icon and opening screen (`pnpm icons`);
    - EAS profiles (`apps/mobile/eas.json`);
    - `docs/SETUP-MOBILE.md` with the owner's steps, costs and the real-phone checklist;
    - an end-to-end check with web, Android-sized and iPhone-sized app players at one table.
  - Not yet tried on real phones: that needs the owner's accounts and phones.
- **Rule change (D60, 2026-12-25):** a round is played when the bids total **11** or more (the brief said 13).
- **Phase 8 files ready, free only (D59, D61):**
  - `render.yaml` and `apps/server/Dockerfile` for the server;
  - `wrangler.jsonc` for the web;
  - `.github/workflows/android-apk.yml` for the APK on GitHub Releases;
  - the Telegram bot in `apps/server/src/telegram`;
  - the owner's steps in `docs/DEPLOY-FREE.md`.
  Going live waits for the owner's free accounts.
- **Then:** Phase 7 (QA) on the live free setup.
- **Waiting on the owner (all free, D59):**
  - a Supabase project, its keys and its redirect URLs;
  - free Cloudflare (web) and Render (server) accounts;
  - free Expo and Firebase accounts, for Android push (then the steps in `docs/SETUP-MOBILE.md`);
  - a Telegram bot made with @BotFather (D58).
  - No domain, Apple Developer or Google Play: the owner chose not to pay (D59).

## Repository map
| Path | What it is |
|---|---|
| `packages/engine` | Rules engine |
| `packages/shared` | Protocol (zod) and types shared by server and clients |
| `packages/client` | Client core shared by web and app: game flow, stores, Arabic/English texts, 3D table. Files ending in `.native.ts(x)` are the phone versions |
| `apps/server` | Fastify + Socket.IO game server (port 8080) |
| `apps/web` | Web app: Vite, React, react-three-fiber (port 5173) |
| `apps/mobile` | Phone app: Expo SDK 58, expo-router |
| `tools/` | Makers for textures, audio, stickers and icons |
| `render.yaml`, `apps/server/Dockerfile`, `wrangler.jsonc`, `.github/workflows/` | Free hosting (D61) |

## Commands
```bash
pnpm install
pnpm typecheck
pnpm test                    # about 347 unit tests
pnpm e2e                     # 15 end-to-end checks, 20–30 min (E2E_ONLY=<text>, E2E_DEBUG=1)
pnpm --filter @l400/mobile export   # the Android and iOS bundles compile
```
- **End-to-end checks:** they drive the web app and the phone app's browser build in headless Chromium.
  - Run them on an otherwise idle machine.
  - Screenshots go to `apps/web/e2e-output/`.
  - Pictures for the README are copied to `docs/screenshots/` as 585 px wide JPEGs.
- **Tests and test ids:** tests sit next to the code. The web and the app use the same test ids.

## Cloud sessions
- **Environment:** use "Lebanese400game". It runs `pnpm install` at start and allows `dl.google.com`
  (the Android SDK).
- **iPhone builds:** Expo's cloud (expo.dev) is blocked from the container. iPhone builds need a Mac, or
  Expo's cloud build run with the owner's Apple account.
- **No phones here:** there is no phone emulator (no KVM). Real-device tests need the owner's phones.
- **Android APK in a fresh container:** install JDK 17 and the Android SDK first (platform 37, build-tools
  37.0.0, NDK 27.1.12297006). The steps are in `apps/mobile/README.md`.
- **Long runs:** start them as background tasks and wait for the notification. Monitor events don't
  arrive here.
- **Git:** Phases 1–6b are on `claude/lebanese-400-game-3vq5mv`, the repository's default branch.
  Phase 6c, the rule change D60 and the free-hosting work (D52–D61) are on `claude/elegant-franklin-bubbiy`,
  which builds on it. No pull requests unless the owner asks.
- **Other tools:** `AGENTS.md` points agents in other tools (e.g. Google Antigravity) to this file.
