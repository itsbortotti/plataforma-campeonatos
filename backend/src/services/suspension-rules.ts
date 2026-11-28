import { applyCardReset, type SuspensionReason as CardReason } from "./card-reset.js";

export type SuspensionReason = CardReason | "manual";

export type CountingMatch = {
  id: string;
  date: Date;
  round: number;
  createdAt: Date;
  homeTeamId: string;
  awayTeamId: string;
  status: string;
  /** false: a data é o dia civil (meia-noite UTC) e o corte do reset vai até o fim desse dia. */
  hasKickoffTime?: boolean;
};

export type CardEventInput = {
  matchId: string;
  playerId: string;
  teamId: string | null;
  type: "yellow_card" | "red_card";
  createdAt: Date;
};

export type ResetInput = {
  playerId: string;
  createdAt: Date;
  clearsPending?: boolean;
};

export type ManualBanInput = {
  playerId: string;
  teamId: string | null;
  reason: string;
  games: number;
  createdAt: Date;
  fulfilledAt: Date | null;
};

export type SuspensionHit = {
  playerId: string;
  reason: SuspensionReason;
  gamesRemaining: number;
  yellowCards: number;
  redCards: number;
  detail: string | null;
};

const COUNTS = new Set(["finished", "awarded"]);

function resetCutoff(match: CountingMatch): Date {
  if (match.hasKickoffTime) return match.date;
  return new Date(match.date.getTime() + 24 * 3600 * 1000);
}

function isPrior(candidate: CountingMatch, target: CountingMatch): boolean {
  if (candidate.id === target.id) return false;
  if (!COUNTS.has(candidate.status)) return false;
  if (candidate.date < target.date) return true;
  if (
    candidate.date.getTime() === target.date.getTime() &&
    candidate.round < target.round
  ) {
    return true;
  }
  return false;
}

function teamPlayed(match: CountingMatch, teamId: string | null): boolean {
  if (!teamId) return false;
  return match.homeTeamId === teamId || match.awayTeamId === teamId;
}

type State = {
  yellow: number;
  pending: number;
  reason: CardReason | null;
  teamId: string | null;
};

/**
 * Suspensões pendentes para `target`.
 *
 * Uma pena só é cumprida numa partida seguinte do time do jogador
 * (finished ou awarded). Jogo de outro time, adiado ou cancelado não conta.
 * Era isso que liberava o Higor: o vermelho dele era "cumprido" por
 * partidas de outros times entre o cartão e o próximo jogo do Tormento.
 */
export function computeSuspensions(input: {
  target: CountingMatch;
  matches: CountingMatch[];
  events: CardEventInput[];
  resets: ResetInput[];
  manuals?: ManualBanInput[];
  rosterTeamByPlayer?: Record<string, string | null>;
  yellowCardLimit: number;
  redSuspensionGames: number;
}): SuspensionHit[] {
  const roster = input.rosterTeamByPlayer ?? {};
  const prior = input.matches
    .filter((match) => isPrior(match, input.target))
    .sort(
      (a, b) =>
        a.date.getTime() - b.date.getTime() ||
        a.round - b.round ||
        a.createdAt.getTime() - b.createdAt.getTime(),
    );

  const eventsByMatch = new Map<string, CardEventInput[]>();
  for (const event of input.events) {
    const list = eventsByMatch.get(event.matchId) ?? [];
    list.push(event);
    eventsByMatch.set(event.matchId, list);
  }

  const resets = [...input.resets].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  );
  const byPlayer = new Map<string, State>();
  let resetIdx = 0;

  const applyResetsUntil = (cutoff: Date) => {
    while (resetIdx < resets.length && resets[resetIdx]!.createdAt <= cutoff) {
      const reset = resets[resetIdx]!;
      const state = byPlayer.get(reset.playerId) ?? {
        yellow: 0,
        pending: 0,
        reason: null,
        teamId: roster[reset.playerId] ?? null,
      };
      applyCardReset(state, reset);
      byPlayer.set(reset.playerId, state);
      resetIdx += 1;
    }
  };

  for (const match of prior) {
    applyResetsUntil(resetCutoff(match));

    for (const state of byPlayer.values()) {
      if (state.pending > 0 && teamPlayed(match, state.teamId)) {
        state.pending -= 1;
        if (state.pending === 0) state.reason = null;
      }
    }

    for (const event of eventsByMatch.get(match.id) ?? []) {
      const state = byPlayer.get(event.playerId) ?? {
        yellow: 0,
        pending: 0,
        reason: null,
        teamId: null,
      };
      state.teamId = event.teamId ?? roster[event.playerId] ?? state.teamId;
      if (event.type === "yellow_card") {
        state.yellow += 1;
        if (state.yellow >= input.yellowCardLimit) {
          state.pending = Math.max(state.pending, 1);
          state.reason = "yellow_accumulation";
          state.yellow = 0;
        }
      } else if (event.type === "red_card") {
        state.pending = Math.max(state.pending, input.redSuspensionGames);
        state.reason = "red_card";
        state.yellow = 0;
      }
      byPlayer.set(event.playerId, state);
    }
  }

  applyResetsUntil(resetCutoff(input.target));

  const hits = new Map<string, SuspensionHit>();
  for (const [playerId, state] of byPlayer) {
    if (state.pending > 0 && state.reason) {
      hits.set(playerId, {
        playerId,
        reason: state.reason,
        gamesRemaining: state.pending,
        yellowCards: state.yellow,
        redCards: state.reason === "red_card" ? 1 : 0,
        detail: null,
      });
    }
  }

  const cutoff = resetCutoff(input.target);
  for (const manual of input.manuals ?? []) {
    if (manual.fulfilledAt && manual.fulfilledAt <= cutoff) continue;
    const teamId = manual.teamId ?? roster[manual.playerId] ?? null;
    let served = 0;
    for (const match of prior) {
      if (match.date <= manual.createdAt) continue;
      if (teamPlayed(match, teamId)) served += 1;
    }
    const remaining = Math.max(0, manual.games - served);
    if (remaining <= 0) continue;
    const existing = hits.get(manual.playerId);
    if (existing) {
      existing.gamesRemaining += remaining;
      existing.detail = manual.reason;
    } else {
      hits.set(manual.playerId, {
        playerId: manual.playerId,
        reason: "manual",
        gamesRemaining: remaining,
        yellowCards: 0,
        redCards: 0,
        detail: manual.reason,
      });
    }
  }

  return [...hits.values()].sort((a, b) => a.playerId.localeCompare(b.playerId));
}
