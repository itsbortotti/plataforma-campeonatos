import { prisma } from "../core/prisma.js";
import { writeAudit } from "./audit.js";
import {
  awardsAreFrozen,
  blendRating,
  selectAwards,
  type RatedPlayer,
} from "./award-rules.js";

export class VotingError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "VotingError";
    this.statusCode = statusCode;
  }
}

const DEFAULTS = {
  votingWindowHours: 48,
  formulaWeightPercent: 50,
  bolaMurchaMinMinutes: 15,
};

type Actor = { id: string; email: string };

export async function getRatingSettings() {
  const existing = await prisma.ratingSettings.findUnique({ where: { id: "default" } });
  if (existing) return existing;
  return prisma.ratingSettings.create({ data: { id: "default", ...DEFAULTS } });
}

export async function saveRatingSettings(
  actor: Actor,
  input: {
    votingWindowHours: number;
    formulaWeightPercent: number;
    bolaMurchaMinMinutes: number;
  },
) {
  const row = await prisma.ratingSettings.upsert({
    where: { id: "default" },
    create: { id: "default", ...input },
    update: input,
  });
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "update",
    entityType: "rating_settings",
    entityId: "default",
    description: "Atualizou as regras da votação de notas",
    details: input,
  });
  return row;
}

function effectiveStatus(window: { status: string; closesAt: Date }): string {
  if (window.status === "published" || window.status === "closed") return window.status;
  if (window.closesAt.getTime() <= Date.now()) return "closed";
  return "open";
}

export async function ensureVotingWindow(
  matchId: string,
  options?: { justFinished?: boolean },
) {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match || match.status !== "finished") return null;
  const settings = await getRatingSettings();
  const existing = await prisma.matchVotingWindow.findUnique({ where: { matchId } });
  if (existing) {
    if (existing.status === "open" && existing.closesAt.getTime() <= Date.now()) {
      return prisma.matchVotingWindow.update({
        where: { id: existing.id },
        data: { status: "closed" },
      });
    }
    return existing;
  }
  // Só o encerramento abre a janela a partir de agora. Uma janela que faltava
  // (jogo antigo, ou partida só editada depois) usa a data do jogo: updatedAt
  // muda ao ajustar horário, rodada ou local e reabriria a votação.
  const opensAt = options?.justFinished ? new Date() : match.date;
  const closesAt = new Date(opensAt.getTime() + settings.votingWindowHours * 3600 * 1000);
  return prisma.matchVotingWindow.create({
    data: {
      matchId,
      status: closesAt.getTime() <= Date.now() ? "closed" : "open",
      opensAt,
      closesAt,
      windowHours: settings.votingWindowHours,
      formulaWeightPercent: settings.formulaWeightPercent,
    },
  });
}

type Played = {
  playerId: string;
  teamId: string;
  nickname: string;
  position: string;
  shirtNumber: number;
  starter: boolean;
  minutes: number;
};

function minutesOf(
  playerId: string,
  starter: boolean,
  events: Array<{
    type: string;
    playerId: string | null;
    playerInId: string | null;
    elapsedSeconds: number;
  }>,
  durationSeconds: number,
): number {
  const subIn = events.find(
    (event) => event.type === "substitution" && event.playerInId === playerId,
  );
  const subOut = events.find(
    (event) =>
      (event.type === "substitution" || event.type === "red_card") &&
      event.playerId === playerId,
  );
  const start = starter ? 0 : subIn?.elapsedSeconds;
  if (start == null) return 0;
  const end = subOut?.elapsedSeconds ?? durationSeconds;
  return Math.max(0, Math.round((end - start) / 60));
}

async function playedPlayers(matchId: string): Promise<{ played: Played[]; durationSeconds: number }> {
  const [match, lineups, events, timer] = await Promise.all([
    prisma.match.findUnique({ where: { id: matchId } }),
    prisma.matchLineup.findMany({
      where: { matchId },
      include: { player: true },
    }),
    prisma.matchEvent.findMany({ where: { matchId } }),
    prisma.matchTimer.findUnique({ where: { matchId } }),
  ]);
  if (!match) return { played: [], durationSeconds: 0 };
  const halves = (match.firstHalfDuration ?? 0) + (match.secondHalfDuration ?? 0);
  const durationSeconds =
    timer && timer.elapsedSeconds > 0
      ? timer.elapsedSeconds
      : halves > 0
        ? halves * 60
        : 40 * 60;
  const entered = new Set(
    events
      .filter((event) => event.type === "substitution" && event.playerInId)
      .map((event) => event.playerInId!),
  );
  const played: Played[] = [];
  for (const lineup of lineups) {
    const starter = lineup.status === "starter";
    if (!starter && !entered.has(lineup.playerId)) continue;
    played.push({
      playerId: lineup.playerId,
      teamId: lineup.teamId,
      nickname: lineup.player.nickname,
      position: lineup.player.position,
      shirtNumber: lineup.shirtNumber,
      starter,
      minutes: minutesOf(lineup.playerId, starter, events, durationSeconds),
    });
  }
  played.sort((a, b) => a.teamId.localeCompare(b.teamId) || a.shirtNumber - b.shirtNumber);
  return { played, durationSeconds };
}

function parseScore(value: number): number {
  if (!Number.isFinite(value) || value < 3 || value > 10) {
    throw new VotingError(400, "A nota precisa ficar entre 3,0 e 10,0.");
  }
  return Math.round(value * 10) / 10;
}

async function voteAverages(matchId: string) {
  const votes = await prisma.matchPlayerVote.findMany({ where: { matchId } });
  const buckets = new Map<string, number[]>();
  for (const vote of votes) {
    const list = buckets.get(vote.playerId) ?? [];
    list.push(vote.score);
    buckets.set(vote.playerId, list);
  }
  const average = new Map<string, { average: number; count: number }>();
  for (const [playerId, scores] of buckets) {
    const sum = scores.reduce((total, score) => total + score, 0);
    average.set(playerId, {
      average: Math.round((sum / scores.length) * 10) / 10,
      count: scores.length,
    });
  }
  return { votes, average };
}

export async function getVotingSummary(matchId: string) {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) throw new VotingError(404, "Partida não encontrada.");
  const window = match.status === "finished" ? await ensureVotingWindow(matchId) : null;
  const settings = await getRatingSettings();
  const [voters, ratings, playedInfo, voteInfo, awards] = await Promise.all([
    prisma.seasonVoter.findMany({
      where: { seasonId: match.seasonId },
      orderBy: { label: "asc" },
    }),
    prisma.matchPlayerRating.findMany({ where: { matchId } }),
    playedPlayers(matchId),
    voteAverages(matchId),
    prisma.matchAward.findMany({
      where: { matchId },
      include: { player: true, team: true },
      orderBy: [{ kind: "asc" }, { rank: "asc" }],
    }),
  ]);
  const votedIds = new Set(voteInfo.votes.map((vote) => vote.voterId));
  const weight = window?.formulaWeightPercent ?? settings.formulaWeightPercent;
  const ratingByPlayer = new Map(ratings.map((rating) => [rating.playerId, rating]));
  return {
    settings: {
      votingWindowHours: settings.votingWindowHours,
      formulaWeightPercent: settings.formulaWeightPercent,
      bolaMurchaMinMinutes: settings.bolaMurchaMinMinutes,
    },
    window: window
      ? {
          id: window.id,
          status: effectiveStatus(window),
          opensAt: window.opensAt.toISOString(),
          closesAt: window.closesAt.toISOString(),
          formulaWeightPercent: window.formulaWeightPercent,
          publishedAt: window.publishedAt?.toISOString() ?? null,
        }
      : null,
    voters: voters.map((voter) => ({
      id: voter.id,
      userId: voter.userId,
      label: voter.label,
      voted: votedIds.has(voter.id),
    })),
    players: playedInfo.played.map((player) => {
      const rating = ratingByPlayer.get(player.playerId);
      const votes = voteInfo.average.get(player.playerId) ?? null;
      const formula = rating?.calculatedRating ?? null;
      return {
        ...player,
        calculatedRating: formula,
        rating: rating?.rating ?? null,
        ratingId: rating?.id ?? null,
        voteAverage: votes?.average ?? null,
        voteCount: votes?.count ?? 0,
        suggested:
          formula == null ? null : blendRating(formula, votes?.average ?? null, weight),
      };
    }),
    awards: awards.map(mapAward),
  };
}

function mapAward(award: {
  id: string;
  kind: string;
  rank: number;
  playerId: string;
  teamId: string;
  rating: number;
  player?: { nickname: string; name: string; photoUrl: string | null } | null;
  team?: { shortName: string; name: string; primaryColor: string } | null;
}) {
  return {
    id: award.id,
    kind: award.kind,
    rank: award.rank,
    playerId: award.playerId,
    teamId: award.teamId,
    rating: award.rating,
    nickname: award.player?.nickname ?? null,
    name: award.player?.name ?? null,
    photoUrl: award.player?.photoUrl ?? null,
    teamShortName: award.team?.shortName ?? null,
    teamName: award.team?.name ?? null,
    teamColor: award.team?.primaryColor ?? null,
  };
}

export async function getPublishedAwards(matchId: string) {
  const window = await prisma.matchVotingWindow.findUnique({ where: { matchId } });
  if (!window || window.status !== "published") return [];
  const awards = await prisma.matchAward.findMany({
    where: { matchId },
    include: { player: true, team: true },
    orderBy: [{ kind: "asc" }, { rank: "asc" }],
  });
  return awards.map(mapAward);
}

export async function setWindowWeight(actor: Actor, matchId: string, formulaWeightPercent: number) {
  const window = await ensureVotingWindow(matchId);
  if (!window) throw new VotingError(409, "A votação abre quando a partida é encerrada.");
  if (window.status === "published") {
    throw new VotingError(409, "A premiação já foi publicada.");
  }
  const updated = await prisma.matchVotingWindow.update({
    where: { id: window.id },
    data: { formulaWeightPercent },
  });
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "update",
    entityType: "match_voting_window",
    entityId: matchId,
    description: "Ajustou o peso da nota final",
    details: { formulaWeightPercent },
  });
  return updated;
}

export async function applyVoteBlend(actor: Actor, matchId: string) {
  const window = await ensureVotingWindow(matchId);
  if (!window) throw new VotingError(409, "A votação abre quando a partida é encerrada.");
  if (window.status === "published") {
    throw new VotingError(409, "A premiação já foi publicada. A nota da súmula ainda pode ser editada, a premiação não.");
  }
  const written = await writeBlendedRatings(matchId, window.formulaWeightPercent, true);
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "update",
    entityType: "match_player_ratings",
    entityId: matchId,
    description: "Aplicou a média entre fórmula e votos",
    details: { formulaWeightPercent: window.formulaWeightPercent, players: written },
  });
  return { updated: written };
}

async function writeBlendedRatings(
  matchId: string,
  weight: number,
  overwrite: boolean,
): Promise<number> {
  const [ratings, voteInfo] = await Promise.all([
    prisma.matchPlayerRating.findMany({ where: { matchId } }),
    voteAverages(matchId),
  ]);
  let updated = 0;
  for (const rating of ratings) {
    const untouched = Math.abs(rating.rating - rating.calculatedRating) < 0.051;
    if (!overwrite && !untouched) continue;
    const votes = voteInfo.average.get(rating.playerId)?.average ?? null;
    const next = blendRating(rating.calculatedRating, votes, weight);
    if (Math.abs(next - rating.rating) < 0.001) continue;
    await prisma.matchPlayerRating.update({
      where: { id: rating.id },
      data: { rating: next },
    });
    updated += 1;
  }
  return updated;
}

export async function publishAwards(actor: Actor, matchId: string) {
  const window = await ensureVotingWindow(matchId);
  if (!window) throw new VotingError(409, "A votação abre quando a partida é encerrada.");
  const existing = await prisma.matchAward.count({ where: { matchId } });
  if (awardsAreFrozen(existing)) {
    return { frozen: true, created: 0 };
  }
  await writeBlendedRatings(matchId, window.formulaWeightPercent, false);
  const settings = await getRatingSettings();
  const [ratings, playedInfo] = await Promise.all([
    prisma.matchPlayerRating.findMany({ where: { matchId }, include: { player: true } }),
    playedPlayers(matchId),
  ]);
  if (ratings.length === 0) {
    throw new VotingError(409, "Gere as notas da súmula antes de publicar.");
  }
  const playedById = new Map(playedInfo.played.map((player) => [player.playerId, player]));
  const rated: RatedPlayer[] = ratings
    .filter((rating) => playedById.has(rating.playerId))
    .map((rating) => {
      const played = playedById.get(rating.playerId)!;
      return {
        playerId: rating.playerId,
        teamId: rating.teamId,
        nickname: rating.player.nickname,
        rating: rating.rating,
        starter: played.starter,
        minutes: played.minutes,
      };
    });
  const selected = selectAwards(rated, settings.bolaMurchaMinMinutes);
  await prisma.$transaction(async (tx) => {
    if (selected.length > 0) {
      await tx.matchAward.createMany({
        data: selected.map((award) => ({
          matchId,
          kind: award.kind,
          rank: award.rank,
          playerId: award.playerId,
          teamId: award.teamId,
          rating: award.rating,
        })),
      });
    }
    await tx.matchVotingWindow.update({
      where: { id: window.id },
      data: { status: "published", publishedAt: new Date() },
    });
  });
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "update",
    entityType: "match_awards",
    entityId: matchId,
    description: "Publicou as premiações da partida",
    details: { awards: selected.length },
  });
  return { frozen: false, created: selected.length };
}

export async function reopenVoting(actor: Actor, matchId: string, hours?: number) {
  const window = await prisma.matchVotingWindow.findUnique({ where: { matchId } });
  if (!window) throw new VotingError(404, "Esta partida ainda não tem votação.");
  if (window.status === "published") {
    throw new VotingError(409, "A premiação já foi publicada.");
  }
  const settings = await getRatingSettings();
  const span = hours ?? settings.votingWindowHours;
  const closesAt = new Date(Date.now() + span * 3600 * 1000);
  const updated = await prisma.matchVotingWindow.update({
    where: { id: window.id },
    data: { status: "open", closesAt, windowHours: span },
  });
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "update",
    entityType: "match_voting_window",
    entityId: matchId,
    description: "Reabriu a votação de notas",
    details: { hours: span },
  });
  return updated;
}

export async function closeVoting(actor: Actor, matchId: string) {
  const window = await prisma.matchVotingWindow.findUnique({ where: { matchId } });
  if (!window) throw new VotingError(404, "Esta partida ainda não tem votação.");
  if (window.status === "published") {
    throw new VotingError(409, "A premiação já foi publicada.");
  }
  const updated = await prisma.matchVotingWindow.update({
    where: { id: window.id },
    data: { status: "closed" },
  });
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "update",
    entityType: "match_voting_window",
    entityId: matchId,
    description: "Encerrou a votação de notas",
  });
  return updated;
}

export async function addSeasonVoter(actor: Actor, seasonId: string, userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new VotingError(404, "Usuário não encontrado.");
  const label = user.displayName?.trim() || user.email;
  const voter = await prisma.seasonVoter.upsert({
    where: { seasonId_userId: { seasonId, userId } },
    create: { seasonId, userId, label },
    update: { label },
  });
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "create",
    entityType: "season_voter",
    entityId: voter.id,
    description: `Incluiu ${label} na lista de votantes`,
    details: { seasonId, userId },
  });
  return voter;
}

export async function removeSeasonVoter(actor: Actor, voterId: string) {
  const voter = await prisma.seasonVoter.delete({ where: { id: voterId } });
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "delete",
    entityType: "season_voter",
    entityId: voterId,
    description: `Removeu ${voter.label} da lista de votantes`,
    details: { seasonId: voter.seasonId },
  });
  return { ok: true };
}

export async function voterAccess(userId: string) {
  const voter = await prisma.seasonVoter.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  if (!voter) return { ok: false as const, label: null, seasonId: null };
  return { ok: true as const, label: voter.label, seasonId: voter.seasonId };
}

export async function getBallot(userId: string, matchId: string) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: { homeTeam: true, awayTeam: true },
  });
  if (!match) throw new VotingError(404, "Partida não encontrada.");
  const stored = await prisma.matchVotingWindow.findUnique({ where: { matchId } });
  const window =
    stored && stored.status === "open" && stored.closesAt.getTime() <= Date.now()
      ? await prisma.matchVotingWindow.update({
          where: { id: stored.id },
          data: { status: "closed" },
        })
      : stored;
  const voter = await prisma.seasonVoter.findUnique({
    where: { seasonId_userId: { seasonId: match.seasonId, userId } },
  });
  const { played } = await playedPlayers(matchId);
  const mine = voter
    ? await prisma.matchPlayerVote.findMany({
        where: { matchId, voterId: voter.id },
      })
    : [];
  const scoreByPlayer = new Map(mine.map((vote) => [vote.playerId, vote.score]));
  const status = window ? effectiveStatus(window) : null;
  let reason: string | null = null;
  if (match.status !== "finished") reason = "A votação abre quando a partida é encerrada.";
  else if (!window) reason = "A votação ainda não foi aberta para esta partida.";
  else if (!voter) reason = "Você não está na lista de votantes desta temporada.";
  else if (status !== "open") reason = "A janela de votação está fechada.";
  else if (played.length === 0) reason = "Ainda não há quem tenha atuado nesta partida.";
  return {
    match: {
      id: match.id,
      round: match.round,
      date: match.date.toISOString(),
      hasKickoffTime: match.hasKickoffTime,
      home: match.homeTeam.shortName,
      away: match.awayTeam.shortName,
      status: match.status,
    },
    window: window
      ? {
          status,
          opensAt: window.opensAt.toISOString(),
          closesAt: window.closesAt.toISOString(),
        }
      : null,
    voter: voter ? { id: voter.id, label: voter.label } : null,
    canVote: reason == null,
    reason,
    players: played.map((player) => ({
      ...player,
      teamShort: player.teamId === match.homeTeamId ? match.homeTeam.shortName : match.awayTeam.shortName,
      myScore: scoreByPlayer.get(player.playerId) ?? null,
    })),
  };
}

export async function saveBallot(
  userId: string,
  matchId: string,
  scores: Array<{ playerId: string; score: number }>,
) {
  const ballot = await getBallot(userId, matchId);
  if (!ballot.canVote || !ballot.voter) {
    throw new VotingError(409, ballot.reason ?? "Não é possível votar agora.");
  }
  const allowed = new Set(ballot.players.map((player) => player.playerId));
  if (scores.length === 0) throw new VotingError(400, "Envie a nota de quem atuou.");
  const seen = new Set<string>();
  for (const score of scores) {
    if (!allowed.has(score.playerId)) {
      throw new VotingError(400, "Há um jogador que não atuou nesta partida.");
    }
    if (seen.has(score.playerId)) {
      throw new VotingError(400, "Nota duplicada para o mesmo jogador.");
    }
    seen.add(score.playerId);
    parseScore(score.score);
  }
  await prisma.$transaction(
    scores.map((score) =>
      prisma.matchPlayerVote.upsert({
        where: {
          matchId_voterId_playerId: {
            matchId,
            voterId: ballot.voter!.id,
            playerId: score.playerId,
          },
        },
        create: {
          matchId,
          voterId: ballot.voter!.id,
          playerId: score.playerId,
          score: parseScore(score.score),
        },
        update: { score: parseScore(score.score) },
      }),
    ),
  );
  return { ok: true };
}

export async function listOpenVotingMatches(userId: string) {
  const seasons = await prisma.seasonVoter.findMany({
    where: { userId },
    select: { seasonId: true },
  });
  if (seasons.length === 0) return [];
  const matches = await prisma.match.findMany({
    where: {
      seasonId: { in: seasons.map((season) => season.seasonId) },
      status: "finished",
    },
    include: {
      homeTeam: true,
      awayTeam: true,
      votingWindow: true,
    },
    orderBy: [{ date: "desc" }],
    take: 30,
  });
  return matches.map((match) => ({
    id: match.id,
    round: match.round,
    date: match.date.toISOString(),
    hasKickoffTime: match.hasKickoffTime,
    home: match.homeTeam.shortName,
    away: match.awayTeam.shortName,
    status: match.votingWindow ? effectiveStatus(match.votingWindow) : "closed",
  }));
}
