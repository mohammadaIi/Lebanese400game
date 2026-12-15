# Lebanese 400 — Decision Register

The owner has final authority. Nothing here changes without explicit approval.

## Confirmed by the specification

| Area | Rule |
|---|---|
| Players | 4 seats, 2 teams, partners opposite, 13 cards each, 52 unique cards, 13 tricks |
| Suits | Red = كبة (Hearts), Blue = بستوني (Spades), Yellow = ديناري (Diamonds), Green = سباتي (Clubs) |
| Ranks | UNO 1 = Ace (قص), 2–9 = 2–9, 0 = 10, +2 = Queen (بنت), Reverse = Jack (شب), Stop = King (ري). No UNO effects, no wilds, no duplicates |
| Order | A > K > Q > J > 10 > 9 > … > 2 |
| Dealing | First dealer = room owner. Server shuffles with a CSPRNG; the dealer only performs the visual gesture |
| Bidding | Individual, 2–11. Total < 13 → redeal. Total ≥ 13 → play |
| Trump | Hearts, permanently |
| Play | Must follow suit if able; otherwise any card (no forced trumping). Highest heart wins, else highest card of the led suit. Winner leads next |
| Scoring | Made bid (tricks ≥ bid) → +bid (extra tricks worth nothing). Broken (مكسور) → −bid (full bid) |
| Winning | One player ≥ 41 AND partner ≥ 0. Checked only after the round ends |
| Simultaneous win | Room owner chooses: one decisive round, or end as a tie |
| Decisive round | One normal round; higher team round total wins |
| Rejoin | Players cannot leave and come back to an active match |

## Owner decisions (2026-11-30)

| # | Question | Decision |
|---|---|---|
| D1 | Direction of play | **To the left.** The player on the dealer's left bids and leads first; play continues to the left (screen: me → left → top → right). The deal also passes to the left each round |
| D2 | Decisive round itself ends tied | Play **another decisive round** (repeat until a team wins) |
| D3 | Bot difficulty | **One** strong, human-like level |
| D4 | Login methods | Email + password, Google, Apple, Guest |
| D5 | Lobby owner powers | Kick player, lock room, move seats/teams |
| D6 | Player leaves mid-match | *Updated 2026-11-30 — see D14.* Pressing **Leave** on purpose is final: **a bot takes the seat** until the match ends. An accidental disconnect is not final — see D14 |
| D7 | Spectators | Owner **approves each** spectator request |
| D8 | Opening trick / local exceptions | None — the specification is complete |
| D9 | XP / ranking | Simple placeholder (XP per win + per made bid, levels, wins leaderboard), marked tunable |
| D10 | Bid visibility | **Public** — each bid is shown to everyone as soon as it is made |
| D11 | Who deals a redeal (total < 13) | The **next dealer** (the player on the previous dealer's left) |
| D12 | Room owner leaving | Before leaving, the owner **must choose another human player** to become owner. If the owner's connection drops, ownership passes after **30 s** to the **next human on the owner's left** (it does not come back automatically on reconnect). With no other human present, the owner leaving closes the lobby / abandons the match |
| D13 | Turn timers | **40 s** to bid, **30 s** to play a card |
| D14 | Disconnect & reconnect | *Owner-approved exception to spec §8.3.* If a player is **disconnected** when their timer ends, **a bot plays for them** — that move and every later one — until they **reconnect**; then the bot stops and the player continues with their own hand. If the player is **still connected** when the timer ends (AFK), the bot plays **that one move only** |
| D15 | Owner does not answer the tie decision | Owner has **60 s**; with no choice, a **decisive round starts automatically** |
| D16 | Ace of Hearts sound | When **قص كبة (red "1")** is played, the owner's clip plays (*"رجعوا لورا خلونا نحكي"* — عمر السوري), cut **1.20 s → 5.15 s** (leading silence skipped; ends at the speaker's natural pause). **Everyone** hears it — players and spectators — whoever played the card (**bots included**). It replaces the normal card sound |
| D17 | Sound style | **Modern casual.** Sound effects and the background music loop are **original, generated in code**. Music can be turned off in Settings |
| D18 | Table theme | **Lebanese café terrace** — wooden table, mosaic floor tiles, string lights, Beirut evening |
| D19 | Card faces | **Pure UNO style** (no traditional suit marks). Card names (e.g. "قص كبة") appear on long-press / hover, plus a small legend |
| D20 | Card back | Black with a red oval and a yellow **"400"** logo (original design) |
| D21 | Arabic game terms | Trick = **فتّة** (plural الفتّات), trump = **طرنيب**, bid = **طلب** |
| D22 | Opponents' hidden hands | **Standing rows of card backs, like the UNO reference** (owner's marks, 2026-12-01 — replaces the held fans and their 50° turn from earlier that day): each side player's row runs along their side of the table from the far corner to the near one, the partner's across the far edge; every card stands almost upright facing the table centre, the next card in front of the one before, so the nearest shows its whole «400» back; slight fan. Partner's cards stay backs (never another player's hand) |
| D23 | Spectator delay | Spectators watch **30 s behind** the live game (all hands, bids, plays, sounds). Enforced on the server: spectators never receive live data. Owner chose 30 s knowing it is partial protection (cards seen may still be unplayed) |
| D24 | Block / report players | **Not needed** |
| D25 | Expiry of friend requests and room invitations | **They don't expire** |
| D26 | Video stickers | The owner's 5 clips are stickers that **pop up beside the sender with sound** for the whole table. **Players only** can send (one every 3 s); spectators see and hear them with their 30 s delay. **Bots sometimes react** (about 60% after winning a trick with the Ace of Hearts, 25% after making their bid, 20% when an opponent is broken; at most one bot sticker per room every 20 s) |
| D27 | Avatars | Each player can **upload a photo or pick a preset character** (Phase 5) |
| D28 | Restart match | Button **«إعادة المباراة»** (فتّة stays = trick) for the **room owner only**, enforced by the server; confirmation «هل أنت متأكد أنك تريد إعادة المباراة؟ سيتم إنهاء المباراة الحالية والبدء من جديد.» with «تأكيد» / «إلغاء». **Only during a match.** Same seats and room; scores, round, bids and tricks back to zero; fresh shuffle and the **owner deals first by tapping the deck**, as at any start. A player who left stays replaced by a bot. Everyone sees "<name> restarted the match"; spectators at their delay. The old match is kept as "restarted" (no result) |
| D29 | Sign-in service | **Supabase Auth** for email + password (with email confirmation and password reset), Google and Apple; guests as before. Our server checks Supabase's token and issues its own game session (2026-12-10) |
| D30 | Guest who creates an account | **Keeps everything**: the guest becomes the account (matches, stats, XP). If that login already belongs to an account, the player signs in to it; the guest's matches are not merged (2026-12-10) |
| D31 | Usernames | **Unique, Arabic or English**: 3–20 letters, digits or `_`, no spaces; uniqueness ignores look-alikes (case, Arabic diacritics/tatweel, أ/إ/آ → ا, ى → ي); a few names reserved; can be changed later. The username is the public player ID (2026-12-10) |
| D32 | Matches with bots | Count for **history, stats and XP**; the **wins leaderboard** counts only matches with at least one other human (2026-12-10) |
| D33 | XP, leavers, photos, deletion (recommended defaults, 2026-12-10) | Finished match: win **+100**, tie **+50**, loss **+25**, plus **+10 per made bid**; abandoned/restarted matches give nothing; level L needs 50·L·(L−1) XP in total (tunable). A player who **leaves mid-match** gets no XP and the match counts as a **loss** for them. **Photos** for accounts (256 px, ≤ 200 KB, stored by our server); guests pick one of 12 preset characters; each bot has its own character. **Delete account** removes the profile and login; past matches show "Deleted player" |
| D34 | Friends (recommended default, 2026-12-10) | **Accounts only** — a guest is asked to create an account (guests can still join by invite link). **Find players by username** (look-alikes match, as in D31; at least 2 letters; up to 10 results with picture, username and level — nothing private). **Requests**: send, accept, reject (the sender is not told), cancel a sent one; if both players send one they become friends at once; requests don't expire (D25). **Remove** a friend at any time (the other player is not told). Limits: 200 friends, 50 waiting sent requests, 30 requests an hour |
| D35 | Online and in-game status (recommended default) | Only **friends** see it: offline, online, in a lobby, playing, watching. The room code is **not** shown — getting into a friend's room needs an invitation, so rooms stay private |
| D36 | Invitations (recommended default) | **Room invitation**: any player seated in a lobby can invite a friend to **play** (join the room). **Game invitation**: a player in a match can invite a friend to **watch**; the room owner still approves each spectator (D7). It arrives as a live pop-up with Join / Watch and stays in the notifications (no expiry, D25); if the room is full, closed or already playing, joining says so. At most one invitation per friend per room per minute |
| D37 | Notifications (recommended default) | **In the app**: a bell with the unread count, a list with actions (accept/reject, join/watch) and live pop-ups. Kinds: friend request, request accepted, room invitation, game invitation, **match result** (only for players who were not at the table when the match ended — the others saw the end screen), **level up**, **welcome** (new account; says when the guest's progress was kept). The latest 100 are kept per player; opening the list marks them read. **Push** to phones and browsers while the app is closed comes with the mobile apps (Phase 6; needs the owner's Firebase / Apple keys). Notification and privacy **settings**: Phase 5d, D41–D43 (moved from 5c on 2026-12-10, when the owner started 5c as rankings and achievements) |
| D38 | Rankings (recommended default, 2026-12-10; follows D9 and D32) | One leaderboard: **ranked wins**. A match is ranked when it was completed with **at least one other human** at the table (guest or account, D32). Only **accounts with a username** are listed — never guests or deleted accounts; a guest's wins count once they create an account (D30). **Periods**: this week (from Monday 00:00 Beirut time), this month (from the 1st, Beirut time), all time. **Scope**: everyone, or my friends and me. Order: most wins, then fewer ranked games, then username; players with the same wins and games share a rank (1, 2, 2, 4). The **top 100** are shown, and my own row is pinned below when I'm not among them. A row shows rank, picture, username, level, wins and games — nothing private. The profile shows the player's rank for each period. Tunable |
| D39 | Achievements (recommended default, 2026-12-10) | **20 badges**: 5 families with bronze · silver · gold tiers — **Table regular** (play 1 · 50 · 200 matches), **Winner** (win 1 · 25 · 100), **On fire** (win 3 · 5 · 10 in a row), **Big bid** (make a bid of 7+ · 9+ · 11), **قص كبة** (play the Ace of Hearts 1 · 25 · 100 times) — and 5 one-off feats: **Clean sheet** (win without breaking one of your bids), **Decider** (win a match settled by a decisive round), **Comeback** (win after your team was 15+ points behind at the end of a round), **Better together** (win with a friend as your partner), **Full table** (finish a match with four people and no bots). Every **completed** match counts, bots included, as for XP (D33); a player who **leaves** earns nothing from that match; restarted and abandoned matches don't count. The server checks badges when a match ends; each badge is unlocked **once**, with its date, and kept. Guests earn badges too and keep them when they create an account; deleting the account removes them. **One notification per match** lists the new badges, with a pop-up (D37). Badges and progress are public on the profile. Tunable |
| D40 | Win streaks & performance stats (recommended default, 2026-12-10) | A **win streak** is wins in a row: a tie or a loss ends it, and leaving counts as a loss (D33). Profiles show the **current and best streak** and the **bid success rate** (made ÷ all bids) next to the existing numbers |
| D41 | Notification settings (recommended default, 2026-12-12) | Switches, **all on** by default: **friend requests**, **request accepted**, **match results**, **level up**, **badges**. Off = the server does not create that notification (not in the bell, no pop-up, later no push); a friend request still waits on the Friends page. **Pop-ups** on/off: off = new notifications only raise the bell count. The welcome note is always sent; invitations are switched in Privacy (D42). Nothing missed while a switch is off is sent later; what is already in the list stays. Guests get the switches that apply to them (results, level up, badges, pop-ups) |
| D42 | Privacy settings (recommended default, 2026-12-12; accounts) | All **on** by default. **Show my online status**: off = friends always see me as offline (D35); I still see theirs. **Friend requests**: off = nobody can send me a new request and I don't appear in player search; my profile says "Not accepting friend requests"; requests already waiting stay and I can answer them, and I can still send my own. **Invitations from friends**: off = a friend who invites me is told I'm not taking invitations; nothing reaches me (D36). **Show me in the rankings**: off = I'm left out of every board (everyone and friends) and the others move up; my profile shows no ranks; my matches still count, so switching back puts me at my real place at once (D38). No blocking or reporting (D24) |
| D43 | Where settings live; account settings (recommended default, 2026-12-12) | Notification and privacy settings are **saved on the server with the player** (account or guest — a guest keeps them on creating an account, D30): they follow the player to every device, apply at once and are enforced by the server. Language, sound, music, graphics and animation stay **on each device**. Settings is one window with 4 tabs: **General · Notifications · Privacy · Account**. Account: picture and username (changed on the profile), the sign-in email and method (shown only to me), **change password** (email accounts — a link is emailed), sign out, delete account |
| D44 | Phone apps (recommended default, 2026-12-14) | **One Expo (React Native) app for Android and iOS** (`apps/mobile`) — not a web page in a wrapper (brief §14). It uses the same server, rules engine and protocol as the web, plus a **shared client core** (`packages/client`: game flow, animations, stores, texts), so the apps behave like the web and web, Android and iPhone players sit at the same table |
| D45 | 3D table on phones (recommended default) | **The same three.js scene** through React Three Fiber's native renderer (expo-gl). Card faces, card back and the terrace textures are drawn by the same code and saved as images for the apps, so they look identical. Graphics quality works as on the web; "auto" picks medium on phones |
| D46 | Language in the apps (recommended default) | The first start follows the phone's language (Arabic → Arabic, otherwise English), as on the web. Changing the language in Settings **restarts the app** — phones need it to switch right-to-left |
| D47 | Phone behaviour (recommended default) | Phones play **upright** (portrait); tablets turn freely. The screen stays on during a match. Sounds follow the iPhone's silent switch. Android's back button during a match opens the Leave confirmation (D6). Coming back to the app reconnects and catches up (D14 covers the time away) |
| D48 | App identity and test builds (recommended default) | **Placeholders until publishing**: name "Lebanese 400" / «٤٠٠ اللبنانية», icon from the card back (D20), links `lebanese400://…`, package / bundle ID `com.lebanese400.app` — the owner can change them until the first store upload (Phase 8). **Test builds** let the tester type the server address (a computer on the home Wi-Fi, so plain `http` is allowed there); store builds don't |
| D49 | Signing in on phones (recommended default, 2026-12-15) | **The same ways as the web (D29)**: email and password inside the app; **Google and Apple open in the phone's own secure sign-in sheet** over the app (never an in-app web page), protected with a one-time secret (PKCE). Links from emails and the sign-in sheet come back into the app at `lebanese400://auth/callback` and `…/auth/reset`. A guest's progress moves to the new account (D30); after signing in from an invitation the player lands in that room (spec §13.3; remembered for 30 minutes). The sign-in is kept in the app's private storage and refreshed when the app is used. A confirmation link opened on another device confirms the email and asks the player to sign in there (web too). Later (6c): Apple's own native "Sign in with Apple" button on iPhones and links that open the app from the web address — both need the owner's Apple account and domain |
| D50 | Profile photo on phones (recommended default) | Chosen with the **phone's own photo picker** and cropped square by the player, then sent as a 256 px JPEG (D33's size limit). The app asks for **no access to all photos, the camera or the microphone** |
| D51 | Social features and settings on phones (recommended default) | **Everything the web has, same rules**: home dashboard, profiles with badges, friends (search, requests, status), the bell, pop-ups and invitations to play or watch, rankings, and the four Settings tabs (General · Notifications · Privacy · Account). Notifications reach the app **while it is open**; notifications to a closed app (push) come in 6c and need the owner's Expo, Firebase and Apple accounts |

## Owner's standing instruction (2026-12-10)

> "From now on take the recommended decisions without asking me."

Open choices are decided with the recommended option and recorded here (marked *recommended default*), so the owner can review or change any of them. Things only the owner can do — creating accounts, keys, payments — are still reported, not decided.

## Pending questions (ask before the relevant phase)

None open right now.

P1–P3 were answered on 2026-11-30 (→ D12–D15); P7 (sound style) → D16–D17. P8 closed by the owner: the Ace of Hearts clip comes from the film *"مرحبا دولة"* and may be used. P4–P6 answered on 2026-12-01 (→ D24, D25, D27).

## Approved operational defaults (Phase 3 plan, 2026-11-30)

| Item | Default |
|---|---|
| Dealing gesture | The dealer has **10 s** to deal; then the cards are dealt automatically |
| Start | All 4 seats filled and every human player ready |
| Kick | Lobby only; a kicked player cannot rejoin that room |
| Nobody connected | The match pauses; after **10 min** with no human connected it is closed as **abandoned** (not counted in statistics) |
| Spectators | Requests expire after 60 s; at most 10 spectators per room |
| Pauses for animation | 1.5 s after each trick, 5 s after each round, 3 s after a redeal (shows the bids) |
| One room at a time | A user can hold a seat in only one active room (lobby or match) at a time |
| Lobby disconnects | A disconnected player keeps their lobby seat; the owner can kick them |
| Room codes / invite links | 6 characters without look-alikes (e.g. `K7QX2M`); link `<web-url>/join/K7QX2M` |

## Implementation notes (no rule impact)

- Card ids are `<suit letter><rank>`: `HA`, `S10`, `DQ`, `C2`.
- Seats 0–3 go around the table to the left; team 0 = seats 0 & 2, team 1 = seats 1 & 3.
- Round scores from a decisive round are also added to players' running totals (for history/statistics); the decisive-round winner is decided only by that round's team totals.
- The dev/test server (`apps/server/scripts/dev-fast.ts`) can shorten timers and lower the target score (e.g. 12) so automated end-to-end runs finish quickly. Production always uses the confirmed values (41 points, 40 s / 30 s timers).

## Status

| Phase | Status |
|---|---|
| 1 — Inspection & clarification | Done |
| 2 — Rules engine + tests | **Done** (`packages/engine`, 61 tests). Database & auth design moves to Phase 3/5 together with the server |
| 3 — Multiplayer backend | **Done** (`packages/shared`, `apps/server`): rooms, invites, guest login, Socket.IO, timers, bot takeover, spectators, Postgres persistence |
| 4 — 3D table (web) | **Done** (`apps/web`, `assets/`, `tools/audio`): café-terrace 3D table, UNO-style card atlas, camera-anchored hand, animation queue, HUD, lobby & invite links, Arabic/English, sounds & music |
| 5 — Dashboard & social | **Done** — 5a accounts & profiles (D29–D33) done, tested end to end against a stand-in for Supabase; goes live once the owner adds the Supabase keys ([SETUP-ACCOUNTS.md](SETUP-ACCOUNTS.md)). 5b friends & notifications (D34–D37) done: search, requests, live status, invitations to play or watch, bell and pop-ups — tested end to end with two accounts; live together with accounts. Push notifications to closed apps come with Phase 6 (owner's Firebase / Apple keys). 5c rankings & achievements (D38–D40) done: weekly / monthly / all-time boards for everyone or friends, 20 badges with progress and one notification per match, win streaks and bid success — tested end to end with two accounts playing a ranked match; live together with accounts. 5d notification & privacy settings (D41–D43) done: a Settings window with General · Notifications · Privacy · Account tabs; switches for each notification kind and for pop-ups; show my online status, friend requests, invitations and "show me in the rankings" — saved with the player on the server, enforced there, and followed live on every device; tested end to end with two accounts and a second device; live together with accounts. Next: Phase 6 |
| 6 — Android / iOS | **In progress** (D44–D51) — one Expo (React Native) app for both, sharing the client core and the 3D scene with the web. **6a done** (`apps/mobile`, `packages/client`): the app plays as a guest (home, lobby, full 3D match with sounds, stickers, spectators, restart) in the same rooms as web players — tested end to end in the app's browser preview against web players (full suite 12/12); the Android and iPhone bundles compile; an Android test APK builds (64-bit phones, Android 7+, test key, asks for the server address — D48). Not yet tried on a real phone; iPhone builds need a Mac or Expo's cloud build with the owner's Apple account. **6b done** (D49–D51): accounts and social in the app — sign up / in with email, Google or Apple (system sign-in sheet, PKCE), username, picture and photo, profile and badges, friends, bell, pop-ups, invitations both ways, rankings and the four Settings tabs; tested end to end in the app's browser preview with a web player (Google round trip through a stand-in for Supabase; full suite 14/14). 6c: links that open the app, push notifications, icons, store builds. Publishing needs the owner's Apple Developer ($99/year) and Google Play ($25 once) accounts (Phase 8) |
| 7 — QA | Not started |
| 8 — Deployment | Not started |
