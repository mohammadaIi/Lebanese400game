/** All server timings in milliseconds. */
export interface Timing {
  /** D13 — owner-confirmed. */
  bidMs: number;
  /** D13 — owner-confirmed. */
  playMs: number;
  /** Approved default: dealer has 10 s for the dealing gesture, then auto-deal. */
  dealMs: number;
  /** D15 — owner-confirmed: then a decisive round starts automatically. */
  tieDecisionMs: number;
  /** Presentation pauses before the next turn starts (animations). */
  trickPauseMs: number;
  roundPauseMs: number;
  redealPauseMs: number;
  /** Bots act after a random, human-like delay in this range. */
  botDelayMinMs: number;
  botDelayMaxMs: number;
  /** D12 — owner-confirmed: ownership passes left after the owner has been gone this long. */
  ownerGraceMs: number;
  /** Approved default: a match with no human connected is abandoned after this long. */
  abandonAfterMs: number;
  /** Approved default: spectator requests expire. */
  spectatorRequestMs: number;
  maxSpectators: number;
  /** D23 — owner-confirmed: spectators watch this far behind the live game. */
  spectatorDelayMs: number;
  /** Idle lobbies / finished rooms are removed after this long. */
  roomIdleMs: number;
}

export const DEFAULT_TIMING: Readonly<Timing> = Object.freeze({
  bidMs: 40_000,
  playMs: 30_000,
  dealMs: 10_000,
  tieDecisionMs: 60_000,
  trickPauseMs: 1_500,
  roundPauseMs: 5_000,
  redealPauseMs: 3_000,
  botDelayMinMs: 800,
  botDelayMaxMs: 2_000,
  ownerGraceMs: 30_000,
  abandonAfterMs: 600_000,
  spectatorRequestMs: 60_000,
  maxSpectators: 10,
  spectatorDelayMs: 30_000,
  roomIdleMs: 600_000,
});
