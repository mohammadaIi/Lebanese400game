# Lebanese 400 — phone apps (Android and iOS)

One Expo / React Native app for both phones (D44). It is a real native app, not a web page in a wrapper.
It talks to the same game server as the web, with the same rules engine and protocol, so web, Android
and iPhone players share one table.

- **Shared client core:** `packages/client` holds the game flow, animations, stores, texts and the 3D table.
  Files ending in `.native.ts(x)` are the phone versions; the web never loads them.
- **3D table:** the same three.js scene as the web, drawn with expo-gl (D45).
  - Card and terrace pictures are painted by the web's code and saved as images in `assets/textures/`.
  - Re-make them after art changes: `pnpm textures`.

## What works (Phases 6a, 6b and 6c)

| Area | In the app |
|---|---|
| Start | Sign in with email and password, Google or Apple (D49), or play as a guest; choose a username. iPhones use Apple's own button (D54) |
| Home | Picture, level and XP, resume a match, create a room, join or watch by code, friends, this week's ranking, my numbers and latest matches, the bell |
| Lobby | Seats, bots, ready, owner controls (D5, D12), invite through the phone's share sheet or copy the link |
| Match | 3D table, tap or swipe to play, bidding, timers, trick and round banners, scoreboard, card legend (D19) |
| End of match | Tie decision (D15), match end, leave (D6), owner restart (D28) |
| Extras | Stickers with video and sound (D26), spectators with approval and the 30 s delay (D7, D23) |
| Sound | Sounds and music, including the Ace of Hearts clip (D16, D17) |
| Profile | Picture (12 characters, or a photo from the phone's picker, D50), username, level, ranks, numbers, badges, match history |
| Friends | Search by username, requests, online status, remove (D34, D35) |
| Notifications | The bell and live pop-ups while the app is open (D37, D51); push when it is closed or in the background, a tap opens the page, the icon shows the unread count (D53) |
| Links | `https://<web address>/join/CODE` and `/watch/CODE` open the app on that room when it is installed (D52) |
| Icon | The card back's red oval and yellow «400»; opening screen on the night colour (D55). Re-make with `pnpm icons` |
| Invitations | Invite friends from the lobby (to play) or the match (to watch); join from the pop-up (D36) |
| Rankings | This week, this month, all time; everyone or friends (D38) |
| Settings | General · Notifications · Privacy · Account, like the web (D41–D43) |
| Phone behaviour (D47) | Arabic right-to-left (changing the language restarts the app, D46), upright on phones, screen stays on, Android back button opens Leave |

**Needs the owner's accounts:** push, links that open the app, Apple's button and the cloud builds go live once
the steps in [docs/SETUP-MOBILE.md](../../docs/SETUP-MOBILE.md) are done (Expo, Firebase, Apple, the domain).
Until then the app works as before: notifications while it is open, links open the web page.

**Accounts** need the owner's Supabase project ([docs/SETUP-ACCOUNTS.md](../../docs/SETUP-ACCOUNTS.md)):
its URL and public key in the build, and `lebanese400://auth/callback` and `lebanese400://auth/reset` in its
redirect URLs (plus `exp://**` while trying it in Expo Go). Without them the app hides accounts and everyone
plays as a guest.

## Try it on your phone (free, Expo Go)

1. Install **Expo Go** from Google Play or the App Store.
2. Put the phone and the computer on the same Wi-Fi.
3. On the computer:

   ```bash
   pnpm install
   pnpm dev:server    # terminal 1: game server on :8080
   pnpm dev:mobile    # terminal 2: shows a QR code
   ```

4. Scan the QR code: with Expo Go on Android, or with the Camera app on iPhone.

The app finds the game server on the same computer by itself. A web player can join the same room from
`pnpm dev:web`.

## Android test APK

A test build installs from the APK file, with no store involved. It asks for the game server's address,
for example `192.168.1.5:8080`, which is the computer running `pnpm dev:server` on the same Wi-Fi (D48).
It runs on Android 7 or newer, on phones with a 64-bit (arm64) processor, which covers phones from recent years.

**To install:** open the `.apk` on the phone and allow "install unknown apps" when Android asks. The app
asks for no special permissions: only internet, sound and keeping the screen on during a match.

**To play:**

1. **On the computer:** run `pnpm install`, then `pnpm dev:server`, and leave it running.
2. **Find the computer's Wi-Fi address:**
   - Windows: `ipconfig`, then "IPv4 Address".
   - Mac: System Settings → Wi-Fi → Details.
   - If Windows asks, allow Node.js on private networks.
3. **On the phone** (same Wi-Fi): open the app, tap ⚙️, type the address under "Game server", for example
   `192.168.1.5:8080`, and tap "Use this server". Then enter your name.
4. **Play** with bots. For a web player too, run `pnpm dev:web` on the computer, open `http://localhost:5173`
   and join with the room code the app shows.

**To build it yourself:**
- Needs JDK 17 or newer and the Android SDK: platform 37, build-tools 37.0.0, NDK 27.1.12297006.
- Android Studio installs the SDK.

```bash
cd apps/mobile
EXPO_PUBLIC_SERVER_PICKER=1 npx expo prebuild -p android --clean
cd android
EXPO_PUBLIC_SERVER_PICKER=1 ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
# → android/app/build/outputs/apk/release/app-release.apk
```

- **Signing:** the test APK is signed with Android's debug key. It is fine for testing, but Google Play
  needs the owner's own upload key (Phase 8).
- **Generated folders:** `android/` and `ios/` are not committed. `expo prebuild` makes them again from
  `app.config.ts`.
- **Rebuilding:** Gradle only watches `apps/mobile` for changes to the game code. After changing
  `packages/` or `assets/`, delete `android/app/build/generated` first, so the game code and media are
  packed again.

## iOS

Building for iPhone needs a Mac with Xcode, or Expo's cloud builds (EAS) with an Apple Developer account
($99 per year). The build profiles are in `eas.json` (D56): `preview` for test phones, `production` for the
App Store. Steps: [docs/SETUP-MOBILE.md](../../docs/SETUP-MOBILE.md) §6.

## Settings at build time

| Variable | What it does |
|---|---|
| `EXPO_PUBLIC_SERVER_URL` | The game server for store builds, e.g. `https://api.example.com`. If not set: in development, the computer running Expo; in test builds, the address typed in the app |
| `EXPO_PUBLIC_SERVER_PICKER=1` | Test build (D48): a field for the server address, and plain `http` allowed on the home Wi-Fi. Store builds leave it out |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Accounts (D49): the Supabase project's URL and public key. Never the service_role key |
| `EXPO_PUBLIC_WEB_URL` | The https web address (D52): links on it open the app. Plain http is ignored |
| `EAS_PROJECT_ID` | The owner's Expo project, needed for push (D53). Without it the app has no push switch |
| `GOOGLE_SERVICES_JSON` | Path to Firebase's `google-services.json`, for Android push (an EAS secret file; never committed) |
| `APP_ID` | Package and bundle ID, `com.lebanese400.app` by default (D48) |
| `EXPO_PUBLIC_E2E`, `EXPO_PUBLIC_FAST` | Hooks for the automated tests only |

## Scripts and checks

```bash
pnpm dev:mobile                           # Expo dev server for Expo Go (press w for a browser preview;
                                          # start the server with CORS_ORIGINS=http://localhost:5173,http://localhost:8081)
pnpm --filter @l400/mobile typecheck
pnpm --filter @l400/mobile test           # bundled media exist; sign-in and invitation links; photo bytes
pnpm --filter @l400/mobile export         # Android + iOS bundles compile (Hermes)
E2E_ONLY=app pnpm e2e                     # the app's browser build plays matches with web players
```

**How the end-to-end checks drive the app:**
- They build the app for the browser and drive it in a phone-sized window.
- The test ids are the same as the web's.
- One check plays a whole match in Arabic beside a web player who joined by the invite link.
- Another has the app's owner approve a web spectator, send a sticker and restart the match.
- Accounts (6b): sign up in Arabic, picture and photo, rename, badges, the Settings tabs, sign out and in,
  and Google all the way back into the app (through the dev server's stand-in for Supabase).
- Social (6b): the app and a web account become friends, see each other online, invite each other and
  are seated through the pop-up's Join; the rankings page.
