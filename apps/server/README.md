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
| `GET /users/:username` · `/users/:username/matches` | Public profile — nothing private |
| `GET /photos/:userId?v=` | Profile photos (`nosniff`, sandboxed) |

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

| Server → client | Contents |
|---|---|
| `room:state` | seats, owner, ready/connected/bot-control flags, spectators (pending requests only to the owner) |
| `game:state` | `{ view, events, timer, serverTime }` — `view` is redacted **per recipient** |
| `room:closed`, `spectate:result` | room closed/abandoned/kicked; spectator decision |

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

## Security

Signed session tokens (HS256) on every socket · zod validation on every message · per-socket rate limit
(burst 20, 10/s) · HTTP rate limits · CORS limited to `CORS_ORIGINS` · 16 KB message limit · shuffling with
`crypto.randomInt` · hidden hands never leave the server (only per-user views) · database tables have Row
Level Security enabled so Supabase's public API cannot read them (the dealt-hands audit log is server-only).

## Deployment notes

- Rooms live **in memory** in a single process: run **one instance** (e.g. Railway/Render). On shutdown,
  matches still running are recorded as abandoned — deploy when no match is in progress. Multi-instance
  scaling (sticky sessions + Redis adapter) is a later step.
- Behind a proxy, enable WebSockets and keep idle timeouts above 30 s.
