# Setting up the phone apps — owner's checklist

The Android and iPhone apps (`apps/mobile`, D44) are built and tested in their browser preview. These steps
need **your accounts and keys**, so only you can do them. Until then:
- guests and accounts play in the app;
- notifications arrive while the app is open (D51);
- invitation links open the web page;
- Apple sign-in uses the sign-in sheet.

Nothing here publishes the app. Publishing to Google Play and the App Store is a separate step (Phase 8),
and it needs the stores' review.

## Costs

| What | Cost | Needed for |
|---|---|---|
| Apple Developer Program | **$99 a year** | Any iPhone build on a real phone, Sign in with Apple, iPhone push, the App Store |
| Google Play Console | **$25 once** | Publishing on Google Play (test APKs don't need it) |
| Expo account (EAS) | Free plan to start | Cloud builds for Android and iPhone, phone push. The free plan includes a number of builds a month; see expo.dev/pricing |
| Firebase | Free | Android push (Firebase Cloud Messaging) |
| A domain | About $10–20 a year | The web address; invitation links that open the app (D52) |
| Browser push keys | Free | Browser notifications (D53) |

## 1. Accounts

1. **Expo:** sign up at expo.dev.
2. **Apple Developer:** enrol at developer.apple.com/programs with the Apple ID you want to own the app.
   Enrolling as an organisation needs a D-U-N-S number and takes longer.
3. **Google Play Console:** play.google.com/console. Needed only when you publish.
4. **Firebase:** console.firebase.google.com, with any Google account.

## 2. Connect the app to your Expo project

On your computer, in the project:

```bash
pnpm install
cd apps/mobile
npx eas-cli login
npx eas-cli init          # creates the project on expo.dev and prints its ID
```

`eas init` asks you to put the project ID in the config. This app reads it from a variable instead, so set it once:

```bash
npx eas-cli env:create --name EAS_PROJECT_ID --value <the project ID> --visibility plaintext --environment preview --environment production
```

For builds on your own computer, also put `EAS_PROJECT_ID=<the project ID>` in `apps/mobile/.env`.

## 3. Push notifications (D53)

### Android: Firebase
1. In Firebase, **Add project** (e.g. `lebanese400`). Google Analytics is not needed.
2. **Add app → Android**, package name `com.lebanese400.app` (or your own `APP_ID`).
3. Download **google-services.json**. Don't commit it: it is in `.gitignore`. Give it to the cloud builds:
   ```bash
   npx eas-cli env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --visibility secret --environment preview --environment production
   ```
4. Let Expo send through Firebase. In Firebase, go to **Project settings → Service accounts → Generate new private key**,
   then upload the key:
   ```bash
   npx eas-cli credentials      # Android → production → Google Service Account → "Push Notifications (FCM V1)" → upload the key
   ```

### iPhone: Apple's push key
The first iPhone build asks to create an **Apple Push Notifications key**: say yes, and EAS stores it.

### Browsers
On the game server:
```bash
pnpm --filter @l400/server push:keys
```
Put the three lines it prints in the server's secret settings:
- `WEB_PUSH_PUBLIC_KEY`
- `WEB_PUSH_PRIVATE_KEY`
- `WEB_PUSH_CONTACT`: `mailto:` with an address you read, or your site's https address.

Keep the private key secret. If you change the keys later, every browser has to switch notifications on again.

### Optional: a push access token
In expo.dev, under **Account settings → Access tokens**, you can turn on *enhanced push security* and make a token.
Put it in the server's `EXPO_ACCESS_TOKEN`. Without it, push still works.

## 4. Sign in with Apple's own button on iPhones (D54)

You need the Apple setup from [SETUP-ACCOUNTS.md](SETUP-ACCOUNTS.md) §5 first. Then:
1. In Supabase, open **Authentication → Sign In / Providers → Apple → Client IDs**. Add the app's bundle ID,
   `com.lebanese400.app`, after the Services ID that is already there, separated by a comma.
2. Nothing else: the iPhone build turns on the *Sign in with Apple* capability for the app ID.

Android and the web keep the sign-in sheet, as before (D49).

## 5. Invitation links that open the app (D52)

They need the production domain, with the web served over https.

1. **The apps' fingerprints:**
   - **Android:** run `npx eas-cli credentials`, then Android → production → Keystore, and copy the **SHA-256** fingerprint.
     Once the app is on Google Play, also copy Play's own key: Play Console → your app → **App integrity → App signing key certificate → SHA-256**.
   - **iPhone:** your **Team ID** (10 characters), at developer.apple.com → Membership details.
2. **Build the web** with these values:
   ```bash
   APPLE_TEAM_ID=ABCDE12345 \
   ANDROID_CERT_SHA256=<eas SHA-256>,<Play SHA-256> \
   pnpm --filter @l400/web build
   ```
   The build adds two files:
   - `/.well-known/apple-app-site-association`
   - `/.well-known/assetlinks.json`
3. **Hosting:** both files must be served:
   - at exactly those paths, with no redirect;
   - as `application/json`. The Apple file has no extension, so most hosts need a rule for it.
4. **Build the apps** with the web address, so they claim links on that domain:
   ```bash
   npx eas-cli env:create --name EXPO_PUBLIC_WEB_URL --value https://play.example.com --visibility plaintext --environment preview --environment production
   ```
5. **Check:**
   - Send yourself `https://<your domain>/join/ABCDEF` and tap it on each phone. It should open the app on that room.
   - On a phone without the app, the same link opens the web page.

## 6. Build the apps

The build profiles are in `apps/mobile/eas.json` (D56):

| Profile | What you get |
|---|---|
| `preview` | A test build that asks for the server address (D48). Android: an **APK** you install from a link. iPhone: an internal build, for phones you have registered |
| `production` | A store build that talks only to the https server. Android: an **App Bundle** (`.aab`) for Google Play. iPhone: an App Store build. The version number goes up by itself |

Set the server and Supabase values for each environment:
- `EXPO_PUBLIC_SERVER_URL`
- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`

Use `env:create` as above. These are public values; never use the service_role key here.

```bash
cd apps/mobile
npx eas-cli device:create                       # iPhone test builds: register each test phone first
npx eas-cli build -p android --profile preview  # an APK link to install on Android phones
npx eas-cli build -p ios --profile preview      # signs in to your Apple account; installs on registered phones
npx eas-cli build --profile production          # store builds, when you are ready (Phase 8)
```

Expo's cloud is blocked from the development container, so run these on your own computer.
An Android APK can also be built in the container without Expo. The steps are in `apps/mobile/README.md`.

## 7. Test with web, Android and iPhone players together

Use a `preview` build on each phone and the web in a browser, all on the same server.

- [ ] **Join:** create a room on the web, share the invitation, and join from the Android phone and the iPhone (link and code).
- [ ] **Play:** play a full match with one bot. Check that:
  - cards, bids and scores match on all three screens;
  - sounds and stickers work;
  - the phones stay upright and the screen stays on.
- [ ] **Leave and return:** switch to another app on a phone mid-match and come back. It catches up.
- [ ] **Spectate:** watch from a second web tab and from a phone.
- [ ] **Push:** sign in on both phones. Close the app and send a friend request or an invitation from the web.
  - The notification arrives, and tapping it opens the right page.
  - With the app open, no notification arrives; the pop-up shows instead.
- [ ] **Badge:** the app icon's number matches the bell, and reading the bell clears it.
- [ ] **Apple sign-in:** sign in with Apple's button on the iPhone, and through the sign-in sheet on Android.
- [ ] **Language:** switch to Arabic. The pages turn right-to-left and notifications arrive in Arabic.
- [ ] **Browser push:** switch it on in the web's Settings → Notifications, close the tab, and get an invitation.

## Settings the apps read when they are built

| Name | Where | What |
|---|---|---|
| `EAS_PROJECT_ID` | EAS variable | Your Expo project, for push |
| `GOOGLE_SERVICES_JSON` | EAS secret file | Firebase's file, for Android push |
| `EXPO_PUBLIC_WEB_URL` | EAS variable | The https web address; links on it open the app |
| `EXPO_PUBLIC_SERVER_URL` | EAS variable | The game server, for store builds |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` | EAS variable | Accounts |
| `APP_ID` | `eas.json` | Package and bundle ID. Change it only before the first store upload (D48) |
| `APPLE_TEAM_ID`, `ANDROID_CERT_SHA256` | Web build | The `.well-known` files for invitation links |
| `WEB_PUSH_*`, `EXPO_ACCESS_TOKEN` | Game server | Browser push; the optional Expo token |
