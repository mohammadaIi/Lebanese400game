# Going live for free — owner's checklist (D59, D61)

Everything here costs **nothing**: no domain, no card, no store fees. You create the free accounts; the
project already has the settings files. Do the steps in order: each one gives an address or a key the next
one needs. Keep a note open to paste them into.

| What | Where it runs | Its address |
|---|---|---|
| Accounts and database | Supabase, free plan | `https://<project>.supabase.co` |
| Game server | Render, free plan (no card) | `https://lebanese400-server.onrender.com` (or similar) |
| Web game | Cloudflare, free plan | `https://lebanese400.<your-account>.workers.dev` |
| Android app | GitHub Releases on this repository | `https://github.com/mohammadaIi/Lebanese400game/releases/latest` |
| Telegram | Your bot, run by the game server | `https://t.me/<your bot>` |

**What free means for players:**
- The server **sleeps after 15 minutes** with nobody playing. The first visit then waits about a minute,
  and the game says "Starting the game server…".
- **iPhone:** players use the web game in Safari or inside Telegram. There is no App Store app ($99 a year).
- **Android:** players download the APK and allow installing it. There is no Google Play listing ($25).
- **Sign in:** email and Google. Sign in with Apple needs Apple's $99 account, so it is off and its button is hidden.
- **Supabase's free plan** pauses a project after a week with no activity. Open its dashboard to wake it.

## 1. Supabase: accounts and the database

Follow [SETUP-ACCOUNTS.md](SETUP-ACCOUNTS.md) §1–§4 (skip §5, Apple). Then note:
- **Project URL** and **anon key**: public, they go into the web and the app.
- **service_role key**: secret, server only.
- **Database address:** Supabase → **Connect** → **Session pooler** → copy the URI and put your database
  password in it. Use the *session pooler*: Render can't reach the direct address.

In **Authentication → URL Configuration**, use the web address from step 4. You can come back and fill it in then.

**Emails:** Supabase's built-in sender only sends a few emails an hour. That is enough to start.

## 2. Make sure Apple is off

In Supabase, **Authentication → Sign In / Providers → Apple** must stay **disabled**. The web and the app read
this and hide the Apple button.

## 3. Render: the game server

1. Sign up at render.com with your GitHub account (free, no card).
2. **New → Blueprint**, pick this repository. Render reads `render.yaml` and proposes the
   `lebanese400-server` web service on the **Free** plan, in Frankfurt.
3. Fill in the values it asks for:
   - `DATABASE_URL`: the session pooler address from step 1.
   - `PUBLIC_WEB_URL`: the web address from step 4. Put a placeholder now and correct it after step 4.
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`: from step 1.
   - `WEB_PUSH_PUBLIC_KEY` and `WEB_PUSH_PRIVATE_KEY`: run `pnpm --filter @l400/server push:keys` on your
     computer and copy the two values. You can leave them empty; browser notifications then stay off.
   - `TELEGRAM_BOT_TOKEN`: from step 6. Leave it empty for now.
4. **Deploy.** When it is live, open `https://<your service>.onrender.com/health`. It should answer `{"ok":true…}`.
   Note this address: it is the **server address**.

Render deploys again by itself each time the branch it follows changes.

## 4. Cloudflare: the web game

1. Sign up at dash.cloudflare.com (free). Choose your account's `workers.dev` name when it asks.
2. **Workers & Pages → Create → Import a repository**, pick this repository. Cloudflare reads `wrangler.jsonc`.
3. **Build settings:**
   - Build command:
     `npx -y pnpm@10.28.0 install --frozen-lockfile && npx -y pnpm@10.28.0 --filter @l400/web build`
   - Deploy command: `npx wrangler deploy`
4. **Build variables:**

   | Name | Value |
   |---|---|
   | `VITE_SERVER_URL` | The server address from step 3 |
   | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | From step 1 |
   | `ANDROID_CERT_SHA256` | From step 5, once the first APK is built. It lets invitation links open the app |
   | `NODE_VERSION` | `22` |

5. **Deploy.** The web game is at `https://lebanese400.<your-account>.workers.dev`.
6. **Go back and connect the addresses:**
   - In Render, set `PUBLIC_WEB_URL` to the web address.
   - In Supabase, under **Authentication → URL Configuration**:
     - set the Site URL to the web address;
     - add `<web address>/auth/callback` and `<web address>/auth/reset` to the redirect URLs.
   - In Google's console, nothing changes: it only knows Supabase's address.

## 5. The Android app on GitHub Releases

**Once: your signing key.** It proves later updates come from you. Make it on your computer; it needs Java.
Keep the file and the passwords safe: losing them means players must uninstall before updating.

```bash
keytool -genkeypair -v -keystore lebanese400-upload.jks -alias lebanese400 -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 lebanese400-upload.jks > key.txt     # on a Mac: base64 -i lebanese400-upload.jks -o key.txt
```

**On GitHub,** go to this repository → **Settings → Secrets and variables → Actions**.

Secrets:

| Secret | Value |
|---|---|
| `L400_UPLOAD_KEYSTORE_BASE64` | The text in `key.txt` |
| `L400_UPLOAD_STORE_PASSWORD` | The keystore's password |
| `L400_UPLOAD_KEY_PASSWORD` | The key's password (the same one if you pressed Enter) |
| `L400_UPLOAD_KEY_ALIAS` | `lebanese400` |

Variables:

| Variable | Value |
|---|---|
| `EXPO_PUBLIC_SERVER_URL` | The server address from step 3 |
| `EXPO_PUBLIC_WEB_URL` | The web address from step 4 |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` | From step 1 |

**Build it:** go to **Actions → Android APK → Run workflow**, type a version (e.g. `0.1.0`), and run it.
- It takes about 30–40 minutes. The APK then appears under **Releases**.
- The run's summary shows your key's **SHA-256**. Put it in Cloudflare's `ANDROID_CERT_SHA256` (step 4) and
  deploy the web again. From then on, invitation links open the app on phones that have it.
- For each new version, run it again with a higher version number. Phones install it over the old one.

**Optional, Android push:** create the free Expo and Firebase accounts as in
[SETUP-MOBILE.md](SETUP-MOBILE.md) §2–§3. Then:
- add the variable `EAS_PROJECT_ID`;
- add the secret `GOOGLE_SERVICES_JSON` (the file's text).

## 6. Telegram: the bot and the game inside Telegram

1. In Telegram, open **@BotFather** → `/newbot`, choose a name ("Lebanese 400") and a username ending in `bot`.
   BotFather gives you the **token**. It is a secret.
2. In Render, set `TELEGRAM_BOT_TOKEN` to the token and save. The server restarts and sets up the bot by itself:
   - it tells Telegram where to send messages;
   - it adds the commands `/play`, `/android` and `/help`, in Arabic and English;
   - it adds the **▶️ 400** menu button that opens the game inside Telegram.
3. Optional, in @BotFather: `/setuserpic` (use `apps/mobile/assets/icon.png`).
4. **Try it:** open `https://t.me/<your bot>` and press Start, then Play.
   - **Room links:** `https://t.me/<your bot>?start=join_K7QX2M` opens room K7QX2M inside Telegram.
   - **Inside Telegram,** guests and email accounts play. Google refuses to sign in inside apps, so the game
     offers to open the browser for Google.
   - **If the server was asleep,** the bot's first answer can take about a minute. Telegram waits and retries.

## 7. Check everything

- [ ] `https://<server>/health` answers.
- [ ] The web game opens. A guest creates a room. A second browser joins with the invitation link.
- [ ] Email sign-up sends the confirmation email. Google sign-in comes back signed in.
- [ ] The Android APK installs, joins a web player's room and plays a match.
- [ ] The Telegram bot answers `/start`. **Play** opens the game inside Telegram, and swiping a card up plays it.
- [ ] After 15 minutes idle, the first visit shows "Starting the game server…" and then works.

## What it would cost to add later

| Option | Cost |
|---|---|
| Your own domain | About $10–20 a year |
| Google Play listing | $25 once |
| iPhone app on the App Store, Sign in with Apple, iPhone push | $99 a year (Apple Developer) |
| A server that never sleeps | Render's paid plans |
