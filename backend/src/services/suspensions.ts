import { prisma } from "../core/prisma.js";
import { resolveCompetitionRules } from "./competition-rules.js";
import {
  computeSuspensions,
  type CardEventInput,
  type CountingMatch,
  type ManualBanInput,
  type ResetInput,
  type SuspensionHit,
} from "./suspension-rules.js";

export type PlayerSuspension = SuspensionHit;

function toCounting(match: {
  id: string;
  date: Date;
  round: number;
  createdAt: Date;
  homeTeamId: string;
  awayTeamId: string;
  status: string;
  hasKickoffTime: boolean;
}): CountingMatch {
  return {
    id: match.id,
    date: match.date,
    round: match.round,
    createdAt: match.createdAt,
    homeTeamId: match.homeTeamId,
    awayTeamId: match.awayTeamId,
    status: match.status,
    hasKickoffTime: match.hasKickoffTime,
  };
}

export async function loadSeasonSuspensionInput(seasonId: string) {
  const season = await prisma.season.findUnique({
    where: { id: seasonId },
    include: { competition: true },
  });
  if (!season) return null;
  const rules = resolveCompetitionRules(season.competition, season);

  const [matches, events, resets, manuals, rosters] = await Promise.all([
    prisma.match.findMany({
      where: { seasonId },
      select: {
        id: true,
        date: true,
        round: true,
        createdAt: true,
        homeTeamId: true,
        awayTeamId: true,
        status: true,
        hasKickoffTime: true,
        homeTeam: { select: { shortName: true } },
        awayTeam: { select: { shortName: true } },
      },
    }),
    prisma.matchEvent.findMany({
      where: {
        match: { seasonId },
        type: { in: ["yellow_card", "red_card"] },
        playerId: { not: null },
      },
      select: {
        id: true,
        matchId: true,
        playerId: true,
        teamId: true,
        type: true,
        createdAt: true,
      },
    }),
    prisma.cardReset.findMany({
      where: { seasonId },
      orderBy: { createdAt: "asc" },
    }),
    prisma.manualSuspension.findMany({ where: { seasonId } }),
    prisma.seasonRoster.findMany({
      where: { seasonId },
      select: { playerId: true, teamId: true },
    }),
  ]);

  const rosterTeamByPlayer: Record<string, string | null> = {};
  for (const roster of rosters) rosterTeamByPlayer[roster.playerId] = roster.teamId;

  const cardEvents: CardEventInput[] = events
    .filter((event) => event.playerId && (event.type === "yellow_card" || event.type === "red_card"))
    .map((event) => ({
      matchId: event.matchId,
      playerId: event.playerId!,
      teamId: event.teamId,
      type: event.type as "yellow_card" | "red_card",
      createdAt: event.createdAt,
    }));

  const resetInputs: ResetInput[] = resets.map((reset) => ({
    playerId: reset.playerId,
    createdAt: reset.createdAt,
    clearsPending: reset.clearsPending,
  }));

  const manualInputs: ManualBanInput[] = manuals.map((manual) => ({
    playerId: manual.playerId,
    teamId: manual.teamId,
    reason: manual.reason,
    games: manual.games,
    createdAt: manual.createdAt,
    fulfilledAt: manual.fulfilledAt,
  }));

  return {
    season,
    rules,
    matches,
    cardEvents,
    resetInputs,
    manualInputs,
    rosterTeamByPlayer,
    events,
  };
}

export async function getSuspensionsForMatch(matchId: string): Promise<PlayerSuspension[]> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true, seasonId: true },
  });
  if (!match) return [];
  const loaded = await loadSeasonSuspensionInput(match.seasonId);
  if (!loaded) return [];
  const target = loaded.matches.find((row) => row.id === matchId);
  if (!target) return [];
  return computeSuspensions({
    target: toCounting(target),
    matches: loaded.matches.map(toCounting),
    events: loaded.cardEvents,
    resets: loaded.resetInputs,
    manuals: loaded.manualInputs,
    rosterTeamByPlayer: loaded.rosterTeamByPlayer,
    yellowCardLimit: loaded.rules.yellowCardLimit,
    redSuspensionGames: loaded.rules.redSuspensionGames,
  });
}

export async function assertLineupNotSuspended(
  matchId: string,
  playerIds: string[],
): Promise<{ ok: true } | { ok: false; suspended: PlayerSuspension[] }> {
  if (playerIds.length === 0) return { ok: true };
  const all = await getSuspensionsForMatch(matchId);
  const set = new Set(playerIds);
  const hit = all.filter((suspension) => set.has(suspension.playerId));
  if (hit.length) return { ok: false, suspended: hit };
  return { ok: true };
}
