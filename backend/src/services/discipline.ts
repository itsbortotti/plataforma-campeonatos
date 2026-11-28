import { prisma } from "../core/prisma.js";
import { loadSeasonSuspensionInput } from "./suspensions.js";
import { computeSuspensions } from "./suspension-rules.js";

const SENTINEL = {
  id: "00000000-0000-0000-0000-000000000000",
  date: new Date("9999-01-01T00:00:00.000Z"),
  round: 9999,
  createdAt: new Date("9999-01-01T00:00:00.000Z"),
  homeTeamId: "none",
  awayTeamId: "none",
  status: "scheduled",
  hasKickoffTime: false,
};

export async function getSeasonDiscipline(seasonId: string) {
  const loaded = await loadSeasonSuspensionInput(seasonId);
  if (!loaded) return null;

  const pending = computeSuspensions({
    target: SENTINEL,
    matches: loaded.matches.map((match) => ({
      id: match.id,
      date: match.date,
      round: match.round,
      createdAt: match.createdAt,
      homeTeamId: match.homeTeamId,
      awayTeamId: match.awayTeamId,
      status: match.status,
      hasKickoffTime: match.hasKickoffTime,
    })),
    events: loaded.cardEvents,
    resets: loaded.resetInputs,
    manuals: loaded.manualInputs,
    rosterTeamByPlayer: loaded.rosterTeamByPlayer,
    yellowCardLimit: loaded.rules.yellowCardLimit,
    redSuspensionGames: loaded.rules.redSuspensionGames,
  });
  const pendingByPlayer = new Map(pending.map((row) => [row.playerId, row]));

  const lastReset = new Map<string, Date>();
  for (const reset of loaded.resetInputs) {
    const current = lastReset.get(reset.playerId);
    if (!current || reset.createdAt > current) lastReset.set(reset.playerId, reset.createdAt);
  }

  const matchById = new Map(loaded.matches.map((match) => [match.id, match]));
  const rosters = await prisma.seasonRoster.findMany({
    where: { seasonId },
    include: {
      player: true,
      team: true,
    },
  });
  const rosterByPlayer = new Map(rosters.map((roster) => [roster.playerId, roster]));

  type Incident = {
    id: string;
    type: "yellow_card" | "red_card";
    matchId: string;
    round: number;
    date: string;
    hasKickoffTime: boolean;
    opponent: string;
    cleared: boolean;
    cancelled: boolean;
  };

  const incidentsByPlayer = new Map<string, Incident[]>();
  const counts = new Map<string, { yellow: number; red: number }>();

  for (const event of loaded.events) {
    if (!event.playerId) continue;
    if (event.type !== "yellow_card" && event.type !== "red_card") continue;
    const match = matchById.get(event.matchId);
    if (!match) continue;
    const cancelled = match.status === "cancelled";
    const resetAt = lastReset.get(event.playerId);
    const cleared = Boolean(resetAt && match.date <= resetAt);
    const roster = rosterByPlayer.get(event.playerId);
    const teamId = roster?.teamId ?? event.teamId;
    const opponent =
      teamId && teamId === match.homeTeamId
        ? match.awayTeam.shortName
        : teamId && teamId === match.awayTeamId
          ? match.homeTeam.shortName
          : `${match.homeTeam.shortName} x ${match.awayTeam.shortName}`;
    const list = incidentsByPlayer.get(event.playerId) ?? [];
    list.push({
      id: event.id,
      type: event.type,
      matchId: match.id,
      round: match.round,
      date: match.date.toISOString(),
      hasKickoffTime: match.hasKickoffTime,
      opponent,
      cleared,
      cancelled,
    });
    incidentsByPlayer.set(event.playerId, list);
    if (!cancelled && !cleared) {
      const count = counts.get(event.playerId) ?? { yellow: 0, red: 0 };
      if (event.type === "yellow_card") count.yellow += 1;
      else count.red += 1;
      counts.set(event.playerId, count);
    }
  }

  const playerIds = new Set<string>([
    ...incidentsByPlayer.keys(),
    ...pendingByPlayer.keys(),
  ]);

  const rows = [...playerIds].map((playerId) => {
    const roster = rosterByPlayer.get(playerId);
    const count = counts.get(playerId) ?? { yellow: 0, red: 0 };
    const suspension = pendingByPlayer.get(playerId) ?? null;
    const incidents = (incidentsByPlayer.get(playerId) ?? []).sort(
      (a, b) => a.round - b.round || a.date.localeCompare(b.date),
    );
    return {
      playerId,
      player: roster?.player
        ? {
            id: roster.player.id,
            name: roster.player.name,
            nickname: roster.player.nickname,
            position: roster.player.position,
            photoUrl: roster.player.photoUrl,
          }
        : null,
      teamId: roster?.teamId ?? "",
      team: roster?.team
        ? {
            id: roster.team.id,
            slug: roster.team.slug,
            name: roster.team.name,
            shortName: roster.team.shortName,
            primaryColor: roster.team.primaryColor,
            secondaryColor: roster.team.secondaryColor,
            logoUrl: roster.team.logoUrl,
          }
        : null,
      yellowCards: count.yellow,
      redCards: count.red,
      gamesRemaining: suspension?.gamesRemaining ?? 0,
      suspensionReason: suspension?.reason ?? null,
      manualReason: suspension?.detail ?? null,
      incidents,
    };
  });

  const players = rosters
    .filter((roster) => roster.player)
    .map((roster) => ({
      id: roster.player.id,
      nickname: roster.player.nickname,
      name: roster.player.name,
      position: roster.player.position,
      teamId: roster.teamId,
      teamName: roster.team?.shortName ?? null,
    }))
    .sort((a, b) => a.nickname.localeCompare(b.nickname, "pt-BR"));

  return {
    yellowCardLimit: loaded.rules.yellowCardLimit,
    rows,
    players,
  };
}
