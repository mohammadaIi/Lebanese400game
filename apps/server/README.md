# @l400/server — Lebanese 400 game server

Authoritative real-time server: **Fastify** (HTTP) + **Socket.IO** (live play) + **Postgres/Supabase** via **Drizzle**.
All rules come from `@l400/engine`; all messages are validated with the schemas in `@l400/shared`.

## Run

```bash
pnpm install
pnpm --filter @l400/server dev        # http://localhost:8080 (memory storage, random JWT secret)
pnpm --filter @l400/server test       # rooms, persistence (PGlite), sockets, auth
pnpm --filter @l400/server smoke      # boots the server and plays a full match over sockets
pnpm --filter @l400/server build      # → dist/index.js ; run with `pnpm --filter @l400/server start`
```

Copy `.env.example` → `.env`. In production `DATABASE_URL` and `JWT_SECRET` are **required** (the server refuses to start without them). Migrations in `drizzle/` run automatically at start-up; `pnpm db:generate` creates new ones after schema changes.

## HTTP

| Route | Purpose |
|---|---|
| `GET /health` | Liveness + number of rooms |
| `POST /auth/guest` `{ displayName }` | Guest login → `{ token, user }` (rate-limited 20/min/IP) |
| `GET /rooms/:code` | Public lobby preview for invite links (no hidden data) |
| `POST /auth/session` `{ accessToken, guestToken? }` | Accounts (D29): checks the Supabase token, returns a game session; the device's guest becomes the account (D30) |
| `GET /me` · `GET /me/profile` · `GET /me/matches?before=` | My account, stats and match history (game token required) |
| `PATCH /me` `{ username?, avatar? }` | Choose/change the unique username (D31) or a preset picture |
| `PUT /me/photo` (image/jpeg\|png\|webp, ≤ 200 KB) | Profile photo for accounts (bytes are checked) |
| `DELETE /me` | Delete the account (profile, photo, Supabase login) |
| `GET /me/settings` · `PATCH /me/settings` `{ notify?: {…}, privacy?: {…} }` | My notification & privacy switches (D41–D43), all on by default. Strict body: known switches, booleans only, at least one; guests may change only `matchResult`, `levelUp`, `achievement`, `popups` (else `403 GUEST_NOT_ALLOWED`); 30/min. Returns the full settings and sends `me:settings` to my other devices |
| `GET /users/:username` · `/users/:username/matches` | Public profile — nothing private: level, stats with win streaks and bid success (D40), badges with progress (D39), rank this week / month / all time (D38) |
| `GET /leaderboard?period=week\|month\|all&scope=all\|friends` | Ranked wins (D38): top 100 + my row; weeks start Monday 00:00 and months on the 1st, Beirut time. Any session; `friends` is for accounts (`403 GUEST_NOT_ALLOWED`); 60/min |
| `GET /photos/:userId?v=` | Profile photos (`nosniff`, sandboxed) |
| `GET /friends` | Friends (D34) with their status (D35), requests waiting for me and mine |
| `GET /friends/search?q=` | Accounts by username, look-alikes match (D31): ≥ 2 letters, ≤ 10 results, public fields + relation |
| `POST /friends/requests` `{ userId }` | Send a request → `{ status: 'sent' }`, or `'friends'` when they had already asked me; `403 REQUESTS_OFF` when they turned friend requests off (D42) |
| `POST /friends/requests/:userId/accept` · `/reject` | Answer a request (reject tells nobody) |
| `DELETE /friends/requests/:userId` | Cancel my request (its notification is taken back) |
| `DELETE /friends/:userId` | Remove a friend (the other player is not told) |
| `GET /notifications` · `POST /notifications/read` | The latest 100 + unread count (D37) · mark all read |

Friends routes are for accounts only (guests get `403 GUEST_NOT_ALLOWED`). Limits (D34): 200 friends, 50 waiting
sent requests (`TOO_MANY_REQUESTS`), 30 new requests an hour (`RATE_LIMITED`), plus per-IP route limits.

Accounts need the owner's Supabase project — see [`docs/SETUP-ACCOUNTS.md`](../../docs/SETUP-ACCOUNTS.md). Without `SUPABASE_URL`, only guest play is offered.

## Socket.IO

Connect with `io(url, { auth: { token } })`. Every client message is sent with an acknowledgement and answered with
`{ ok: true, data } | { ok: false, error: { code, message } }`.

| Client → server | Who |
|---|---|
| `room:create`, `room:join {code}`, `room:leave {newOwnerUserId?}`, `room:ready {ready}` | players |
| `room:addBot {seat}`, `room:removeBot`, `room:fillBots`, `room:kick {seat}`, `room:lock {locked}`, `room:swapSeats {a,b}`, `room:transferOwner {userId}`, `room:start` | owner |
| `spectate:request {code}`, `spectate:leave` / `spectate:decide {userId, approve}` | anyone / owner |
| `game:action {seq, action}` — `deal`, `bid {amount}`, `play {cardId}`, `decideTie {decision}` | player on turn / owner |
| `me:activeRoom` | find the room to return to after an app restart |
| `room:invite {userId}` | a seated player with an account invites a friend (D36): lobby → to play, match → to watch; once per friend per room per minute; `INVITES_OFF` when the friend turned invitations off (D42) |

| Server → client | Contents |
|---|---|
| `room:state` | seats, owner, ready/connected/bot-control flags, spectators (pending requests only to the owner) |
| `game:state` | `{ view, events, timer, serverTime }` — `view` is redacted **per recipient** |
| `room:closed`, `spectate:result` | room closed/abandoned/kicked; spectator decision |
| `friend:status {userId, status}` | a friend is now offline / online / lobby / playing / watching (friends only; never a room code, D35) |
| `friends:changed` | my friends or requests changed — fetch `GET /friends` again |
| `notify:new` · `notify:removed {id}` · `notify:read` | a new notification (D37) · one taken back (answered/cancelled request) · all read on another device |
| `me:settings` | my notification & privacy settings, changed on another device (D43) |

Online status counts every connected socket of an account (any screen). Presence, like rooms, lives in memory.

The client never sends a seat: the server takes it from the session. `seq` must match the current match
sequence, so replays and double-clicks are rejected (`STALE_SEQ` triggers an automatic resync).

## Behaviour (owner-confirmed, see `docs/DECISIONS.md`)

- Timers: deal 10 s, **bid 40 s, play 30 s**, tie decision 60 s (then a decisive round starts).
- Timer runs out while the player is **disconnected** → a bot plays for them until they reconnect.
  Runs out while **connected** (AFK) → the bot plays that one move only.
- **Leave** during a match is final — a bot plays the seat to the end.
- Owner must name a new owner to leave; if the owner drops, ownership passes after 30 s to the next connected human on their left.
- Spectators need the owner's approval and see all four hands; they cannot act.
- No human connected → the match pauses; abandoned after 10 minutes.
- **Rankings** (D38): a completed match with at least one other human is ranked; only accounts with a username are
  listed. Boards are cached for 60 s and refreshed when a ranked match is saved.
- **Badges** (D39): checked when a match is saved — every completed match counts (bots included); a player who left
  earns nothing; each badge is stored once (`user_achievements`) and announced in **one** notification per match.
- **Settings** (D41–D43): stored per player in `user_settings` (jsonb, read tolerantly — a missing switch counts as on),
  so a guest keeps them on creating an account. The server enforces them: a switched-off notification kind is never
  created (welcome and invitations always are; invitations are refused instead, `INVITES_OFF`); a player who hides
  their online status is offline to friends (and counts as offline until their settings are loaded); players with
  friend requests off are left out of search and refused new requests (`REQUESTS_OFF`); players hidden from the
  rankings are left out of every board in SQL and their profile shows no ranks — their matches still count.

## Security

Signed session tokens (HS256) on every socket · zod validation on every message · per-socket rate limit
(burst 20, 10/s) · HTTP rate limits · CORS limited to `CORS_ORIGINS` · 16 KB message limit · shuffling with
`crypto.randomInt` · hidden hands never leave the server (only per-user views) · database tables have Row
Level Security enabled so Supabase's public API cannot read them (the dealt-hands audit log is server-only).

## Deployment notes

- Rooms and online status live **in memory** in a single process: run **one instance** (e.g. Railway/Render).
  On shutdown, matches still running are recorded as abandoned — deploy when no match is in progress.
  Multi-instance scaling (sticky sessions + Redis adapter, shared presence) is a later step.
- Behind a proxy, enable WebSockets and keep idle timeouts above 30 s.
