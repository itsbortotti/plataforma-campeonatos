import { describe, expect, it } from "vitest";
import { computeSuspensions, type CountingMatch } from "./suspension-rules.js";

const TORMENTO = "tormento";
const DINAMO = "dinamo";
const ALFA = "alfa";
const BETA = "beta";
const HIGOR = "higor";

function match(
  partial: Pick<CountingMatch, "id" | "date" | "round" | "homeTeamId" | "awayTeamId" | "status">,
): CountingMatch {
  return { ...partial, createdAt: partial.date, hasKickoffTime: false };
}

const rules = { yellowCardLimit: 3, redSuspensionGames: 1 };

describe("suspensão pendente bloqueia a próxima partida do time", () => {
  const redMatch = match({
    id: "red",
    date: new Date("2026-11-16T00:00:00.000Z"),
    round: 8,
    homeTeamId: TORMENTO,
    awayTeamId: ALFA,
    status: "finished",
  });
  const otherTeams = match({
    id: "others",
    date: new Date("2026-11-23T00:00:00.000Z"),
    round: 9,
    homeTeamId: ALFA,
    awayTeamId: BETA,
    status: "finished",
  });
  const postponed = match({
    id: "postponed",
    date: new Date("2026-11-23T00:00:00.000Z"),
    round: 9,
    homeTeamId: TORMENTO,
    awayTeamId: DINAMO,
    status: "postponed",
  });
  const cancelled = match({
    id: "cancelled",
    date: new Date("2026-11-24T00:00:00.000Z"),
    round: 9,
    homeTeamId: TORMENTO,
    awayTeamId: BETA,
    status: "cancelled",
  });
  const target = match({
    id: "next",
    date: new Date("2026-11-30T00:00:00.000Z"),
    round: 10,
    homeTeamId: TORMENTO,
    awayTeamId: DINAMO,
    status: "scheduled",
  });

  const red = {
    matchId: redMatch.id,
    playerId: HIGOR,
    teamId: TORMENTO,
    type: "red_card" as const,
    createdAt: redMatch.date,
  };

  it("não cumpre o vermelho em jogo de outro time, adiado ou cancelado", () => {
    const hits = computeSuspensions({
      target,
      matches: [redMatch, otherTeams, postponed, cancelled, target],
      events: [red],
      resets: [],
      ...rules,
    });
    expect(hits).toEqual([
      {
        playerId: HIGOR,
        reason: "red_card",
        gamesRemaining: 1,
        yellowCards: 0,
        redCards: 1,
        detail: null,
      },
    ]);
  });

  it("cumpre quando o próprio time joga uma partida encerrada depois do cartão", () => {
    const served = match({
      id: "served",
      date: new Date("2026-11-23T00:00:00.000Z"),
      round: 9,
      homeTeamId: TORMENTO,
      awayTeamId: DINAMO,
      status: "finished",
    });
    const hits = computeSuspensions({
      target,
      matches: [redMatch, served, target],
      events: [red],
      resets: [],
      ...rules,
    });
    expect(hits).toEqual([]);
  });

  it("ignora cartão de partida cancelada", () => {
    const voided = match({
      id: "void",
      date: new Date("2026-11-16T00:00:00.000Z"),
      round: 8,
      homeTeamId: TORMENTO,
      awayTeamId: ALFA,
      status: "cancelled",
    });
    const hits = computeSuspensions({
      target,
      matches: [voided, target],
      events: [{ ...red, matchId: voided.id }],
      resets: [],
      ...rules,
    });
    expect(hits).toEqual([]);
  });

  it("a baixa com clearsPending tira a pena antes da próxima partida", () => {
    const hits = computeSuspensions({
      target,
      matches: [redMatch, otherTeams, target],
      events: [red],
      resets: [
        {
          playerId: HIGOR,
          createdAt: new Date("2026-11-28T15:00:00.000Z"),
          clearsPending: true,
        },
      ],
      ...rules,
    });
    expect(hits).toEqual([]);
  });

  it("suspensão manual desconta só os jogos seguintes do time", () => {
    const after = match({
      id: "after",
      date: new Date("2026-11-20T00:00:00.000Z"),
      round: 9,
      homeTeamId: TORMENTO,
      awayTeamId: ALFA,
      status: "finished",
    });
    const hits = computeSuspensions({
      target,
      matches: [after, otherTeams, target],
      events: [],
      resets: [],
      manuals: [
        {
          playerId: HIGOR,
          teamId: TORMENTO,
          reason: "Conduta",
          games: 2,
          createdAt: new Date("2026-11-18T12:00:00.000Z"),
          fulfilledAt: null,
        },
      ],
      ...rules,
    });
    expect(hits).toEqual([
      {
        playerId: HIGOR,
        reason: "manual",
        gamesRemaining: 1,
        yellowCards: 0,
        redCards: 0,
        detail: "Conduta",
      },
    ]);
  });
});
