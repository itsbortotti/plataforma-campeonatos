import { Prisma, type CommunityScoreKind, type Match, type Player, type Team } from "@prisma/client";
import { prisma } from "../core/prisma.js";
import { currentMonthKey, deriveAccountStatus, isMonthKey, saoPauloDate, type ChargeStatus } from "../billing/domain.js";
import {
  KIND_LABEL,
  TIE_BREAK_RULE,
  assertSettings,
  buildBoard,
  describeRules,
  helpChoiceAllowed,
  helpChoices,
  monthLabel,
  monthWindow,
  nextMonthKey,
  type ScoreKind,
  type ScoreSettings,
} from "./ranking.js";
import { cancelCollectiblePayment } from "../billing/month-batch.js";
import {
  CommunityError,
  assertMonthOpen,
  getSettings,
  grantAutomatic,
  isMonthClosed,
  isUniqueConstraint,
  settingsOf,
  toKind,
} from "./ledger.js";

const playerCard = {
  id: true,
  name: true,
  nickname: true,
  rosters: {
    where: { season: { isCurrent: true }, teamId: { not: null } },
    take: 1,
    select: { team: { select: { name: true } } },
  },
} as const;

type Actor = { id: string; email: string };

function asKind(kind: CommunityScoreKind): ScoreKind {
  return kind;
}

export async function loadBoard(monthKey: string, now = new Date()) {
  const [entries, closes] = await Promise.all([
    prisma.communityScoreEntry.findMany({
      where: { reversedAt: null },
      include: { player: { select: playerCard } },
    }),
    prisma.communityMonthClose.findMany(),
  ]);
  return buildBoard({
    now,
    focusMonth: monthKey,
    closes: closes.map((close) => ({
      monthKey: close.monthKey,
      championPlayerId: close.championPlayerId,
      championName: close.championName,
      championNickname: close.championNickname,
      championPoints: close.championPoints,
      tieBreakPoints: close.tieBreakPoints,
      prizeMonth: close.prizeMonth,
      waived: close.waived,
      prizeNote: close.prizeNote,
    })),
    entries: entries.map((entry) => ({
      playerId: entry.playerId,
      name: entry.player.name,
      nickname: entry.player.nickname,
      teamName: entry.player.rosters[0]?.team?.name ?? null,
      kind: asKind(entry.kind),
      points: entry.points,
      occurredAt: entry.occurredAt,
    })),
  });
}

async function boardPayload(month: string | undefined) {
  const focus = isMonthKey(month) ? month : currentMonthKey();
  const [board, settingsRow] = await Promise.all([loadBoard(focus), getSettings()]);
  const settings = settingsOf(settingsRow);
  return {
    ...board,
    tieBreakRule: TIE_BREAK_RULE,
    rules: describeRules(settings),
    settings,
    settingsUpdatedAt: settingsRow.updatedAt.toISOString(),
  };
}

export async function getPublicBoard(month: string | undefined) {
  const payload = await boardPayload(month);
  return {
    month: payload.month,
    monthLabel: payload.monthLabel,
    isCurrent: payload.isCurrent,
    closed: payload.closed,
    champion: payload.champion,
    ranking: payload.ranking,
    history: payload.history,
    tieBreakRule: payload.tieBreakRule,
    rules: payload.rules,
    ratingVoteDeadlineHours: payload.settings.ratingVoteDeadlineHours,
  };
}

export async function getAdminOverview(month: string | undefined) {
  const payload = await boardPayload(month);
  const [referrals, matches, players] = await Promise.all([
    prisma.communityReferral.findMany({
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 100,
      include: {
        referrer: { select: { id: true, name: true, nickname: true } },
        referred: { select: { id: true, name: true, nickname: true } },
      },
    }),
    prisma.match.findMany({
      orderBy: { date: "desc" },
      take: 40,
      include: {
        homeTeam: { select: { shortName: true } },
        awayTeam: { select: { shortName: true } },
      },
    }),
    prisma.player.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, nickname: true },
    }),
  ]);

  const referredIds = referrals
    .map((referral) => referral.referredPlayerId)
    .filter((id): id is string => Boolean(id));
  const played = await playedPlayerIds(referredIds);

  return {
    ...payload,
    settings: { ...payload.settings, updatedAt: payload.settingsUpdatedAt },
    referrals: referrals.map((referral) => ({
      id: referral.id,
      status: referral.status,
      referredName: referral.referredName,
      note: referral.note,
      createdAt: referral.createdAt.toISOString(),
      reviewedAt: referral.reviewedAt?.toISOString() ?? null,
      referrer: referral.referrer,
      referred: referral.referred,
      hasPlayed: referral.referredPlayerId
        ? played.has(referral.referredPlayerId)
        : false,
    })),
    matches: matches.map((match) => ({
      id: match.id,
      round: match.round,
      date: match.date.toISOString(),
      label: `Rodada ${match.round} · ${match.homeTeam.shortName} x ${match.awayTeam.shortName}`,
    })),
    players,
  };
}

async function playedPlayerIds(playerIds: string[]): Promise<Set<string>> {
  if (playerIds.length === 0) return new Set();
  const [lineups, events] = await Promise.all([
    prisma.matchLineup.findMany({
      where: {
        playerId: { in: playerIds },
        match: { status: { in: ["finished", "awarded"] } },
      },
      select: { playerId: true },
    }),
    prisma.matchEvent.findMany({
      where: {
        match: { status: { in: ["finished", "awarded"] } },
        OR: [
          { playerId: { in: playerIds } },
          { assistPlayerId: { in: playerIds } },
          { playerInId: { in: playerIds } },
        ],
      },
      select: { playerId: true, assistPlayerId: true, playerInId: true },
    }),
  ]);
  const ids = new Set<string>();
  for (const lineup of lineups) ids.add(lineup.playerId);
  for (const event of events) {
    if (event.playerId) ids.add(event.playerId);
    if (event.assistPlayerId) ids.add(event.assistPlayerId);
    if (event.playerInId) ids.add(event.playerInId);
  }
  return ids;
}

export async function saveScoreSettings(input: ScoreSettings) {
  const message = assertSettings(input);
  if (message) throw new CommunityError(400, message);
  const row = await prisma.communityScoreSettings.upsert({
    where: { id: "default" },
    update: input,
    create: { id: "default", ...input },
  });
  return { ...settingsOf(row), updatedAt: row.updatedAt.toISOString() };
}

type MatchSide = Match & { homeTeam: Team; awayTeam: Team; lineups: Array<{ teamId: string; playerId: string; player: Player }> };

async function loadMatch(matchId: string): Promise<MatchSide> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      homeTeam: true,
      awayTeam: true,
      lineups: { include: { player: true } },
    },
  });
  if (!match) throw new CommunityError(404, "Partida não encontrada.");
  return match;
}

async function eligiblePlayers(match: MatchSide, teamId?: string) {
  const teamIds = teamId ? [teamId] : [match.homeTeamId, match.awayTeamId];
  const rows: Array<{
    playerId: string;
    name: string;
    nickname: string;
    teamId: string;
    teamName: string;
  }> = [];
  for (const id of teamIds) {
    const teamName = id === match.homeTeamId ? match.homeTeam.name : match.awayTeam.name;
    const lined = match.lineups.filter((lineup) => lineup.teamId === id);
    if (lined.length > 0) {
      for (const lineup of lined) {
        rows.push({
          playerId: lineup.playerId,
          name: lineup.player.name,
          nickname: lineup.player.nickname,
          teamId: id,
          teamName,
        });
      }
      continue;
    }
    const rosters = await prisma.seasonRoster.findMany({
      where: { seasonId: match.seasonId, teamId: id },
      include: { player: true },
      orderBy: { player: { name: "asc" } },
    });
    for (const roster of rosters) {
      rows.push({
        playerId: roster.playerId,
        name: roster.player.name,
        nickname: roster.player.nickname,
        teamId: id,
        teamName,
      });
    }
  }
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (seen.has(row.playerId)) return false;
    seen.add(row.playerId);
    return true;
  });
}

export async function getMatchMarks(matchId: string, teamId?: string) {
  const match = await loadMatch(matchId);
  if (teamId && match.homeTeamId !== teamId && match.awayTeamId !== teamId) {
    throw new CommunityError(403, "Partida de outro time.");
  }
  const settings = settingsOf(await getSettings());
  const players = await eligiblePlayers(match, teamId);
  const marks = await prisma.communityScoreEntry.findMany({
    where: {
      matchId,
      reversedAt: null,
      automatic: false,
      kind: { in: ["on_time", "late", "help", "presence", "no_show", "referral", "council_bonus"] },
    },
  });
  const slots = new Map(
    players.map((player) => [
      player.playerId,
      {
        arrival: null as "on_time" | "late" | null,
        helpPoints: null as number | null,
        attendance: null as "presence" | "no_show" | null,
        referral: false,
        council: false,
      },
    ]),
  );
  for (const mark of marks) {
    const slot = slots.get(mark.playerId);
    if (!slot) continue;
    if (mark.kind === "on_time") slot.arrival = "on_time";
    if (mark.kind === "late") slot.arrival = "late";
    if (mark.kind === "help") slot.helpPoints = mark.points;
    if (mark.kind === "presence") slot.attendance = "presence";
    if (mark.kind === "no_show") slot.attendance = "no_show";
    if (mark.kind === "referral") slot.referral = true;
    if (mark.kind === "council_bonus") slot.council = true;
  }
  return {
    match: {
      id: match.id,
      round: match.round,
      date: match.date.toISOString(),
      label: `Rodada ${match.round} · ${match.homeTeam.shortName} x ${match.awayTeam.shortName}`,
      monthKey: currentMonthKey(match.date),
      monthClosed: await isMonthClosed(currentMonthKey(match.date)),
    },
    settings: {
      onTimePoints: settings.onTimePoints,
      latePoints: settings.latePoints,
      presencePoints: settings.presencePoints,
      noShowPoints: settings.noShowPoints,
      helpCapPerMatch: settings.helpCapPerMatch,
      helpChoices: helpChoices(settings),
      referralPoints: settings.referralPoints,
      councilBonusPoints: settings.councilBonusPoints,
    },
    players: players.map((player) => ({
      ...player,
      ...slots.get(player.playerId),
    })),
  };
}

export type MarkInput = {
  playerId: string;
  arrival: "on_time" | "late" | "none";
  helpPoints: number;
  attendance: "presence" | "no_show" | "none";
  /** Ausente: não mexe no lançamento. O editor antigo não envia estes campos. */
  referral?: boolean;
  council?: boolean;
};

export async function saveMatchMarks(input: {
  matchId: string;
  marks: MarkInput[];
  actorId: string;
  teamId?: string;
  /** Indicação e bônus do conselho só o admin lança. O capitão não. */
  allowBonus?: boolean;
}) {
  const match = await loadMatch(input.matchId);
  if (input.teamId && match.homeTeamId !== input.teamId && match.awayTeamId !== input.teamId) {
    throw new CommunityError(403, "Partida de outro time.");
  }
  await assertMonthOpen(match.date);
  const settings = settingsOf(await getSettings());
  const allowed = new Set((await eligiblePlayers(match, input.teamId)).map((player) => player.playerId));
  for (const mark of input.marks) {
    if (!allowed.has(mark.playerId)) {
      throw new CommunityError(400, "Jogador fora deste jogo.");
    }
    if (mark.helpPoints !== 0 && !helpChoiceAllowed(mark.helpPoints, settings)) {
      throw new CommunityError(400, "Valor de ajuda fora da tabela ou do teto do jogo.");
    }
  }

  await prisma.$transaction(async (tx) => {
    for (const mark of input.marks) {
      await applyPair(tx, {
        match,
        playerId: mark.playerId,
        actorId: input.actorId,
        active: mark.arrival,
        left: { kind: "on_time", points: settings.onTimePoints, note: "Chegou na hora" },
        right: { kind: "late", points: settings.latePoints, note: "Atrasou" },
      });
      await applyPair(tx, {
        match,
        playerId: mark.playerId,
        actorId: input.actorId,
        active: mark.attendance,
        left: { kind: "presence", points: settings.presencePoints, note: "Confirmou e apareceu" },
        right: { kind: "no_show", points: settings.noShowPoints, note: "Confirmou e faltou sem avisar" },
      });
      await setMark(tx, {
        match,
        playerId: mark.playerId,
        actorId: input.actorId,
        kind: "help",
        points: mark.helpPoints,
        active: mark.helpPoints > 0,
        note: "Ajuda na organização",
      });
      const referral = input.allowBonus ? mark.referral : undefined;
      const council = input.allowBonus ? mark.council : undefined;
      if (referral !== undefined) {
        await setMark(tx, {
          match,
          playerId: mark.playerId,
          actorId: input.actorId,
          kind: "referral",
          points: settings.referralPoints,
          active: referral,
          note: "Indicação neste jogo",
        });
      }
      if (council !== undefined) {
        await setMark(tx, {
          match,
          playerId: mark.playerId,
          actorId: input.actorId,
          kind: "council_bonus",
          points: settings.councilBonusPoints,
          active: council,
          note: "Bônus do conselho neste jogo",
        });
      }
    }
  });
  return getMatchMarks(input.matchId, input.teamId);
}

type Tx = Prisma.TransactionClient;

async function applyPair(
  tx: Tx,
  input: {
    match: MatchSide;
    playerId: string;
    actorId: string;
    active: string;
    left: { kind: ScoreKind; points: number; note: string };
    right: { kind: ScoreKind; points: number; note: string };
  },
) {
  const leftOn = input.active === input.left.kind;
  const rightOn = input.active === input.right.kind;
  await setMark(tx, {
    match: input.match,
    playerId: input.playerId,
    actorId: input.actorId,
    kind: input.left.kind,
    points: input.left.points,
    active: leftOn,
    note: input.left.note,
  });
  await setMark(tx, {
    match: input.match,
    playerId: input.playerId,
    actorId: input.actorId,
    kind: input.right.kind,
    points: input.right.points,
    active: rightOn,
    note: input.right.note,
  });
}

async function setMark(
  tx: Tx,
  input: {
    match: MatchSide;
    playerId: string;
    actorId: string;
    kind: ScoreKind;
    points: number;
    active: boolean;
    note: string;
  },
) {
  const referenceKey = `match:${input.match.id}:${input.playerId}:${input.kind}`;
  const kind = toKind(input.kind);
  const row = await tx.communityScoreEntry.findUnique({
    where: { kind_referenceKey: { kind, referenceKey } },
  });
  if (!input.active) {
    if (!row || row.reversedAt) return;
    await tx.communityScoreEntry.update({
      where: { id: row.id },
      data: {
        reversedAt: new Date(),
        reversedById: input.actorId,
        referenceKey: `${referenceKey}:rev:${row.id}`,
      },
    });
    return;
  }
  if (!row) {
    await tx.communityScoreEntry.create({
      data: {
        playerId: input.playerId,
        kind,
        points: input.points,
        matchId: input.match.id,
        referenceKey,
        automatic: false,
        note: input.note,
        createdById: input.actorId,
        occurredAt: input.match.date,
      },
    });
    return;
  }
  await tx.communityScoreEntry.update({
    where: { id: row.id },
    data: {
      points: input.points,
      note: input.note,
      createdById: input.actorId,
      occurredAt: input.match.date,
      reversedAt: null,
      reversedById: null,
    },
  });
}

export async function grantCouncilBonus(input: {
  playerId: string;
  note?: string | null;
  actorId: string;
}) {
  const player = await prisma.player.findUnique({
    where: { id: input.playerId },
    select: { id: true },
  });
  if (!player) throw new CommunityError(404, "Jogador não encontrado.");
  const occurredAt = new Date();
  await assertMonthOpen(occurredAt);
  const settings = settingsOf(await getSettings());
  return prisma.communityScoreEntry.create({
    data: {
      playerId: input.playerId,
      kind: "council_bonus",
      points: settings.councilBonusPoints,
      automatic: false,
      note: input.note?.trim() || "Bônus do conselho",
      createdById: input.actorId,
      occurredAt,
    },
    select: { id: true, points: true },
  });
}

export async function reverseEntry(entryId: string, actorId: string) {
  const entry = await prisma.communityScoreEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw new CommunityError(404, "Lançamento não encontrado.");
  if (entry.reversedAt) throw new CommunityError(400, "Esse lançamento já foi estornado.");
  await assertMonthOpen(entry.occurredAt);
  const referenceKey =
    entry.automatic || !entry.referenceKey
      ? entry.referenceKey
      : `${entry.referenceKey}:rev:${entry.id}`;
  return prisma.communityScoreEntry.update({
    where: { id: entry.id },
    data: {
      reversedAt: new Date(),
      reversedById: actorId,
      referenceKey,
    },
    select: { id: true },
  });
}

export async function getStatement(playerId: string, month: string | undefined) {
  const player = await prisma.player.findUnique({
    where: { id: playerId },
    select: { id: true, name: true, nickname: true },
  });
  if (!player) throw new CommunityError(404, "Jogador não encontrado.");
  const focus = isMonthKey(month) ? month : null;
  const window = focus ? monthWindow(focus) : null;
  const entries = await prisma.communityScoreEntry.findMany({
    where: {
      playerId,
      ...(window ? { occurredAt: { gte: window.start, lt: window.end } } : {}),
    },
    orderBy: { occurredAt: "desc" },
    include: {
      match: {
        select: {
          round: true,
          homeTeam: { select: { shortName: true } },
          awayTeam: { select: { shortName: true } },
        },
      },
      createdBy: { select: { displayName: true, email: true } },
      reversedBy: { select: { displayName: true, email: true } },
    },
  });
  const active = entries.filter((entry) => !entry.reversedAt);
  return {
    player,
    month: focus,
    total: active.reduce((sum, entry) => sum + entry.points, 0),
    entries: entries.map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      kindLabel: KIND_LABEL[asKind(entry.kind)],
      points: entry.points,
      automatic: entry.automatic,
      note: entry.note,
      occurredAt: entry.occurredAt.toISOString(),
      reversedAt: entry.reversedAt?.toISOString() ?? null,
      createdBy:
        entry.createdBy?.displayName ||
        entry.createdBy?.email ||
        (entry.automatic ? "Sistema" : "—"),
      reversedBy: entry.reversedBy?.displayName || entry.reversedBy?.email || null,
      matchLabel: entry.match
        ? `Rodada ${entry.match.round} · ${entry.match.homeTeam.shortName} x ${entry.match.awayTeam.shortName}`
        : null,
    })),
  };
}

/** Um ponto por rodada quando o voto das Notas (janela do PR das notas) é salvo. */
export async function awardRatingVoteForUser(userId: string, matchId: string) {
  const player = await prisma.player.findFirst({
    where: { userId },
    select: { id: true },
  });
  if (!player) return "skipped" as const;
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true, seasonId: true, round: true },
  });
  if (!match) return "skipped" as const;
  const settings = settingsOf(await getSettings());
  return grantAutomatic({
    playerId: player.id,
    kind: "rating_vote",
    points: settings.ratingVotePoints,
    referenceKey: `rating-vote:${player.id}:${match.seasonId}:${match.round}`,
    matchId: match.id,
    occurredAt: new Date(),
    note: `Voto nas notas da rodada ${match.round}`,
  });
}

export async function createReferral(input: {
  referrerPlayerId: string;
  referredName: string;
  referredPlayerId?: string | null;
  note?: string | null;
  createdById: string;
}) {
  const referredName = input.referredName.trim();
  if (referredName.length < 2) {
    throw new CommunityError(400, "Diga o nome de quem você está indicando.");
  }
  if (input.referredPlayerId && input.referredPlayerId === input.referrerPlayerId) {
    throw new CommunityError(400, "Você não pode indicar a si mesmo.");
  }
  if (input.referredPlayerId) {
    const referred = await prisma.player.findUnique({
      where: { id: input.referredPlayerId },
      select: { id: true },
    });
    if (!referred) throw new CommunityError(400, "Jogador indicado não encontrado.");
  }
  const referrer = await prisma.player.findUnique({
    where: { id: input.referrerPlayerId },
    select: { id: true },
  });
  if (!referrer) throw new CommunityError(400, "Jogador que indicou não encontrado.");

  const duplicate = await prisma.communityReferral.findFirst({
    where: {
      referrerPlayerId: input.referrerPlayerId,
      status: { in: ["pending", "approved"] },
      ...(input.referredPlayerId
        ? { referredPlayerId: input.referredPlayerId }
        : { referredName: { equals: referredName, mode: "insensitive" } }),
    },
    select: { id: true },
  });
  if (duplicate) throw new CommunityError(400, "Essa indicação já existe.");

  return prisma.communityReferral.create({
    data: {
      referrerPlayerId: input.referrerPlayerId,
      referredPlayerId: input.referredPlayerId ?? null,
      referredName,
      note: input.note?.trim() || null,
      createdById: input.createdById,
    },
    select: { id: true },
  });
}

async function findPlayedMatch(playerId: string): Promise<string | null> {
  const lineup = await prisma.matchLineup.findFirst({
    where: {
      playerId,
      match: { status: { in: ["finished", "awarded"] } },
    },
    orderBy: { match: { date: "desc" } },
    select: { matchId: true },
  });
  if (lineup) return lineup.matchId;
  const event = await prisma.matchEvent.findFirst({
    where: {
      match: { status: { in: ["finished", "awarded"] } },
      OR: [{ playerId }, { assistPlayerId: playerId }, { playerInId: playerId }],
    },
    orderBy: { match: { date: "desc" } },
    select: { matchId: true },
  });
  return event?.matchId ?? null;
}

export async function approveReferral(
  actor: Actor,
  referralId: string,
  referredPlayerId?: string,
) {
  const referral = await prisma.communityReferral.findUnique({ where: { id: referralId } });
  if (!referral) throw new CommunityError(404, "Indicação não encontrada.");
  if (referral.status !== "pending") {
    throw new CommunityError(400, "Essa indicação já foi analisada.");
  }
  const playerId = referredPlayerId || referral.referredPlayerId;
  if (!playerId) {
    throw new CommunityError(400, "Vincule o jogador indicado antes de aprovar.");
  }
  if (playerId === referral.referrerPlayerId) {
    throw new CommunityError(400, "O indicado não pode ser quem indicou.");
  }
  const player = await prisma.player.findUnique({
    where: { id: playerId },
    select: { id: true, name: true },
  });
  if (!player) throw new CommunityError(400, "Jogador indicado não encontrado.");
  const playedMatchId = await findPlayedMatch(playerId);
  if (!playedMatchId) {
    throw new CommunityError(
      400,
      "O indicado ainda não jogou uma partida. A aprovação fica para quando ele entrar em campo.",
    );
  }
  const settings = settingsOf(await getSettings());
  const now = new Date();
  await assertMonthOpen(now);
  const granted = await grantAutomatic({
    playerId: referral.referrerPlayerId,
    kind: "referral",
    points: settings.referralPoints,
    referenceKey: `referral:${referral.id}`,
    matchId: playedMatchId,
    occurredAt: now,
    note: `Indicou ${player.name}`,
  });
  if (granted === "skipped") {
    throw new CommunityError(409, "Esse mês da Comunidade SFL já foi fechado.");
  }
  await prisma.communityReferral.update({
    where: { id: referral.id },
    data: {
      status: "approved",
      referredPlayerId: playerId,
      referredName: player.name,
      reviewedById: actor.id,
      reviewedAt: now,
      playedMatchId,
    },
  });
  return { ok: true, points: settings.referralPoints };
}

export async function rejectReferral(actor: Actor, referralId: string) {
  const referral = await prisma.communityReferral.findUnique({ where: { id: referralId } });
  if (!referral) throw new CommunityError(404, "Indicação não encontrada.");
  if (referral.status !== "pending") {
    throw new CommunityError(400, "Essa indicação já foi analisada.");
  }
  await prisma.communityReferral.update({
    where: { id: referral.id },
    data: {
      status: "rejected",
      reviewedById: actor.id,
      reviewedAt: new Date(),
    },
  });
  return { ok: true };
}

export async function closeCommunityMonth(actor: Actor, monthKey: string) {
  if (!isMonthKey(monthKey)) throw new CommunityError(400, "Mês inválido.");
  if (monthKey > currentMonthKey()) {
    throw new CommunityError(400, "Não dá para fechar um mês que ainda não começou.");
  }
  const board = await loadBoard(monthKey);
  if (board.closed) throw new CommunityError(409, "Este mês já foi fechado.");
  const leader = board.ranking[0];
  if (!leader || leader.points <= 0) {
    throw new CommunityError(400, "Ninguém com pontos positivos para ser campeão neste mês.");
  }
  const prizeMonth = nextMonthKey(monthKey);
  const now = new Date();

  let closed;
  try {
    closed = await prisma.$transaction(async (tx) => {
      const openCharge = await tx.billingCharge.findFirst({
        where: {
          kind: "subscription",
          referenceMonth: prizeMonth,
          waivedAt: null,
          status: { in: ["pending", "overdue"] },
          playerBilling: { playerId: leader.playerId },
        },
        orderBy: { dueDate: "asc" },
      });
      const paidCharge = openCharge
        ? null
        : await tx.billingCharge.findFirst({
            where: {
              kind: "subscription",
              referenceMonth: prizeMonth,
              status: { in: ["received", "confirmed"] },
              playerBilling: { playerId: leader.playerId },
            },
            orderBy: { dueDate: "asc" },
          });
      const charge = openCharge;
      let waived = false;
      let prizeNote = paidCharge
        ? `Prêmio registrado. A mensalidade de ${monthLabel(prizeMonth)} já estava paga, então a isenção não foi aplicada.`
        : "Prêmio registrado. Não havia mensalidade deste jogador no mês seguinte, então nenhuma cobrança foi criada.";
      if (charge) {
        const reason = `Isenção Comunidade SFL — campeão de ${monthLabel(monthKey)}`;
        await tx.billingCharge.update({
          where: { id: charge.id },
          data: { waivedAt: now, waiverReason: reason, invoiceUrl: null },
        });
        waived = true;
        prizeNote = `Isenção registrada na mensalidade de ${monthLabel(prizeMonth)}.`;
        const charges = await tx.billingCharge.findMany({
          where: {
            kind: "subscription",
            playerBilling: { playerId: leader.playerId },
          },
          select: { status: true, dueDate: true, waivedAt: true },
        });
        const status = deriveAccountStatus(
          charges
            .filter((item) => item.status !== "canceled")
            .map((item) => ({
              kind: "subscription" as const,
              status: (item.waivedAt ? "received" : item.status) as ChargeStatus,
              dueDate: item.dueDate.toISOString().slice(0, 10),
            })),
          saoPauloDate(now),
        );
        await tx.playerBilling.update({
          where: { playerId: leader.playerId },
          data: { status },
        });
      }
      return tx.communityMonthClose.create({
        data: {
          monthKey,
          championPlayerId: leader.playerId,
          championName: leader.name,
          championNickname: leader.nickname,
          championPoints: leader.points,
          tieBreakPoints: leader.tieBreakPoints,
          prizeMonth,
          billingChargeId: charge?.id ?? null,
          waived,
          prizeNote,
          closedById: actor.id,
        },
      });
    });
  } catch (error) {
    if (isUniqueConstraint(error)) {
      throw new CommunityError(409, "Este mês já foi fechado.");
    }
    throw error;
  }

  if (closed.waived && closed.billingChargeId) {
    const charge = await prisma.billingCharge.findUnique({
      where: { id: closed.billingChargeId },
      select: { asaasPaymentId: true },
    });
    if (charge) {
      try {
        await cancelCollectiblePayment(charge.asaasPaymentId);
      } catch {
        throw new CommunityError(
          502,
          "O mês foi fechado e a isenção ficou gravada, mas a fatura no Asaas não foi cancelada. Use Isentar de novo.",
        );
      }
    }
  }
  return closed;
}

export async function playerIdForUser(userId: string): Promise<string | null> {
  const player = await prisma.player.findFirst({
    where: { userId },
    select: { id: true },
  });
  return player?.id ?? null;
}
