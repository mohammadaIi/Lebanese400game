# Setting up accounts (Supabase) — owner's checklist

Accounts (D29) use **Supabase Auth**: email + password, Google and Apple. Until these steps are done the
game works exactly as before with **guest play only**. Everything else (profiles, usernames, pictures,
XP, match history) is built and tested already.

Costs: Supabase's free plan is enough to start. Sign in with Apple needs an **Apple Developer** account
($99/year — also needed later for the iPhone app). Google is free.

## 1. Create the Supabase project

1. Go to <https://supabase.com>, sign in, **New project** (any name, e.g. `lebanese400`; pick a region near your players, e.g. Frankfurt).
2. When it is ready, open **Project Settings → API** and note:
   - **Project URL** (e.g. `https://abcd1234.supabase.co`)
   - **anon / public key** — safe to put in the app
   - **service_role key** — **secret**, server only
3. (Optional, recommended) use the same project's Postgres for the game: **Project Settings → Database → Connection string (pooler URI)** → the server's `DATABASE_URL`.

## 2. Email + password

**Authentication → Sign In / Providers → Email**: enabled, **Confirm email: on**.
New players get a confirmation email; "Forgot your password?" sends a reset link.

For real use, set up your own email sender (**Authentication → Emails → SMTP settings**, e.g. Resend, Brevo
or Postmark): Supabase's built-in sender only allows a few emails per hour and is meant for testing.

## 3. Where players come back to (redirect URLs)

**Authentication → URL Configuration**
- **Site URL**: your web app, e.g. `https://play.example.com`
- **Redirect URLs**: add `https://play.example.com/auth/callback` and `https://play.example.com/auth/reset`
  (and `http://localhost:5173/auth/callback`, `http://localhost:5173/auth/reset` for development)
- **Phone apps (D49)**: also add `lebanese400://auth/callback` and `lebanese400://auth/reset`.
  While trying the app in Expo Go, also add `exp://**` (remove it before going live).

## 4. Google

1. <https://console.cloud.google.com> → create a project → **APIs & Services → OAuth consent screen** (External, app name "Lebanese 400", your email).
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   - Authorized redirect URI: `https://<your-project>.supabase.co/auth/v1/callback`
3. Copy the **Client ID** and **Client secret** into Supabase: **Authentication → Sign In / Providers → Google** → enable.

## 5. Apple (needs the Apple Developer account)

1. <https://developer.apple.com/account> → **Certificates, Identifiers & Profiles**:
   - an **App ID** with *Sign in with Apple*, then a **Services ID** (e.g. `com.example.lebanese400.web`) with *Sign in with Apple* configured:
     domain = `<your-project>.supabase.co`, return URL = `https://<your-project>.supabase.co/auth/v1/callback`
   - a **Key** with *Sign in with Apple* → download the `.p8` file, note the Key ID and your Team ID.
2. Supabase: **Authentication → Sign In / Providers → Apple** → enable, fill in the Services ID, Team ID, Key ID and the `.p8` key
   (Supabase turns them into the client secret; Apple requires renewing it every 6 months).

## 6. Give the keys to the apps

| Where | Setting | Value |
|---|---|---|
| Web app (`apps/web/.env.local` or the hosting's build settings) | `VITE_SUPABASE_URL` | Project URL |
| | `VITE_SUPABASE_ANON_KEY` | anon / public key |
| Game server (`apps/server/.env` or the hosting's secrets) | `SUPABASE_URL` | Project URL |
| | `SUPABASE_SERVICE_ROLE_KEY` | service_role key (**secret**) |
| | `SUPABASE_JWT_SECRET` | only for older projects that still use a shared JWT secret |
| Phone apps (`apps/mobile/.env.local` or the EAS build profile) | `EXPO_PUBLIC_SUPABASE_URL` | Project URL |
| | `EXPO_PUBLIC_SUPABASE_ANON_KEY` | anon / public key |

Never put the service_role key in the web or mobile app.

## How it works (for reference)

- The app signs in with Supabase, then sends the Supabase token **once** to our game server (`POST /auth/session`),
  which checks it (signature from the project's public keys, issuer, audience, expiry) and gives back its own game session.
- A guest who creates an account on the same device keeps their matches and XP (D30).
- Phones (D49): Google and Apple open in the phone's secure sign-in sheet and hand a one-time code back to the app
  (`lebanese400://auth/callback`); the app proves it started the sign-in (PKCE) and swaps the code for the session.
  Email links (confirm, new password) open the app the same way — on the phone where they were asked for.
- "Delete account" removes the profile, photo and username and — with the service_role key — the Supabase login (D33).
- Tests and development use a small stand-in for Supabase Auth inside the dev server (`apps/server/scripts/fakeSupabaseAuth.ts`), never in production.
