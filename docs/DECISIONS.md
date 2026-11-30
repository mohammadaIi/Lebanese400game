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
| D6 | Player leaves mid-match | **A bot takes the seat** so the match can finish (no human rejoin) |
| D7 | Spectators | Owner **approves each** spectator request |
| D8 | Opening trick / local exceptions | None — the specification is complete |
| D9 | XP / ranking | Simple placeholder (XP per win + per made bid, levels, wins leaderboard), marked tunable |
| D10 | Bid visibility | **Public** — each bid is shown to everyone as soon as it is made |
| D11 | Who deals a redeal (total < 13) | The **next dealer** (the player on the previous dealer's left) |

## Pending questions (ask before the relevant phase)

| # | Question | Needed for |
|---|---|---|
| P1 | If the room owner left and a bot took their seat, who makes the tie decision (decisive round vs tie)? | Phase 3 |
| P2 | Turn timer: how long may a human take to bid/play before something happens, and what happens (auto-play by bot)? | Phase 3 |
| P3 | Disconnection: replace with a bot immediately, or after a grace period (e.g. 30 s)? | Phase 3 |
| P4 | Can players block / report other players? | Phase 5 |
| P5 | Do friend requests and room invitations expire? | Phase 5 |
| P6 | Avatar customization (upload photo, preset avatars, both)? | Phase 5 |
| P7 | Sound effects / music style | Phase 4 |

## Implementation notes (no rule impact)

- Card ids are `<suit letter><rank>`: `HA`, `S10`, `DQ`, `C2`.
- Seats 0–3 go around the table to the left; team 0 = seats 0 & 2, team 1 = seats 1 & 3.
- Round scores from a decisive round are also added to players' running totals (for history/statistics); the decisive-round winner is decided only by that round's team totals.

## Status

| Phase | Status |
|---|---|
| 1 — Inspection & clarification | Done |
| 2 — Rules engine + tests | **Done** (`packages/engine`, 61 tests). Database & auth design moves to Phase 3/5 together with the server |
| 3 — Multiplayer backend | Next |
| 4 — 3D table (web) | Not started |
| 5 — Dashboard & social | Not started |
| 6 — Android / iOS | Not started |
| 7 — QA | Not started |
| 8 — Deployment | Not started |
