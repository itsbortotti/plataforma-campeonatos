import { Prisma, type CommunityScoreKind, type Match, type Player, type Team } from "@prisma/client";
import { prisma } from "../core/prisma.js";
import { currentMonthKey, isMonthKey } from "../billing/domain.js";
import { BillingError } from "../billing/service.js";
import { waivePlayerMonth } from "../billing/month-batch.js";
import { waiverChangesMonth } from "../billing/month-state.js";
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
import {
  missingTaskSeeds,
  normalizeCatalogPatch,
  occurredAtForMonth,
  prepareMatchTaskMarks,
  prepareMonthTask,
  taskReferenceKey,
  taskSaveAction,
  withTaskRules,
  type CatalogPatch,
  type TaskCatalogItem,
  type TaskToggle,
} from "./tasks.js";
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
  registrationStatus: true,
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
    entries: entries
      .filter((entry) => entry.player.registrationStatus === "approved")
      .map((entry) => ({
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
  const [board, settingsRow, tasks] = await Promise.all([
    loadBoard(focus),
    getSettings(),
    readCommunityTasks(),
  ]);
  const settings = settingsOf(settingsRow);
  return {
    ...board,
    tieBreakRule: TIE_BREAK_RULE,
    rules: withTaskRules(describeRules(settings), tasks),
    settings,
    tasks,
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
      where: { isActive: true, registrationStatus: "approved" },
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
        if (lineup.player.registrationStatus !== "approved") continue;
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
      if (roster.player.registrationStatus !== "approved") continue;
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
  const [settings, tasks, entries] = await Promise.all([
    getSettings().then(settingsOf),
    listCommunityTasks(),
    prisma.communityScoreEntry.findMany({
      where: { matchId, reversedAt: null },
    }),
  ]);
  const players = await eligiblePlayers(match, teamId);
  const monthEntries = await monthScopedEntries(
    tasks,
    players.map((player) => player.playerId),
    currentMonthKey(match.date),
  );
  const basePoints = new Map<string, number>();
  const taskMarks = new Map<string, Array<{ taskId: string; note: string | null }>>();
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
  for (const mark of entries) {
    if (mark.kind === "task") {
      rememberTask(taskMarks, mark.playerId, mark.taskId, mark.note);
      continue;
    }
    basePoints.set(mark.playerId, (basePoints.get(mark.playerId) ?? 0) + mark.points);
    const slot = slots.get(mark.playerId);
    if (!slot || mark.automatic) continue;
    if (mark.kind === "on_time") slot.arrival = "on_time";
    if (mark.kind === "late") slot.arrival = "late";
    if (mark.kind === "help") slot.helpPoints = mark.points;
    if (mark.kind === "presence") slot.attendance = "presence";
    if (mark.kind === "no_show") slot.attendance = "no_show";
    if (mark.kind === "referral") slot.referral = true;
    if (mark.kind === "council_bonus") slot.council = true;
  }
  for (const mark of monthEntries) {
    rememberTask(taskMarks, mark.playerId, mark.taskId, mark.note);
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
    tasks: tasks.map(publicTask),
    players: players.map((player) => ({
      ...player,
      ...slots.get(player.playerId),
      basePoints: basePoints.get(player.playerId) ?? 0,
      taskMarks: taskMarks.get(player.playerId) ?? [],
    })),
  };
}

function rememberTask(
  taskMarks: Map<string, Array<{ taskId: string; note: string | null }>>,
  playerId: string,
  taskId: string | null,
  note: string | null,
) {
  if (!taskId) return;
  const list = taskMarks.get(playerId) ?? [];
  if (list.some((item) => item.taskId === taskId)) return;
  list.push({ taskId, note });
  taskMarks.set(playerId, list);
}

async function monthScopedEntries(
  tasks: TaskCatalogItem[],
  playerIds: string[],
  monthKey: string,
) {
  const taskIds = tasks.filter((task) => task.scope === "month").map((task) => task.id);
  if (taskIds.length === 0 || playerIds.length === 0) return [];
  const window = monthWindow(monthKey);
  return prisma.communityScoreEntry.findMany({
    where: {
      kind: "task",
      reversedAt: null,
      playerId: { in: playerIds },
      taskId: { in: taskIds },
      occurredAt: { gte: window.start, lt: window.end },
    },
    select: { playerId: true, taskId: true, note: true },
  });
}

function publicTask(task: TaskCatalogItem) {
  return {
    id: task.id,
    code: task.code,
    name: task.name,
    points: task.points,
    active: task.active,
    sortOrder: task.sortOrder,
    requiresNote: task.requiresNote,
    scope: task.scope,
    detail: task.detail,
  };
}

async function readCommunityTasks(): Promise<TaskCatalogItem[]> {
  const rows = await prisma.communityTask.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    points: row.points,
    active: row.active,
    sortOrder: row.sortOrder,
    requiresNote: row.requiresNote,
    scope: row.scope,
    detail: row.detail,
  }));
}

export async function listCommunityTasks(): Promise<TaskCatalogItem[]> {
  await ensureCommunityTasks();
  return readCommunityTasks();
}

async function ensureCommunityTasks() {
  const existing = await prisma.communityTask.findMany({ select: { code: true } });
  const missing = missingTaskSeeds(existing.map((row) => row.code));
  if (missing.length === 0) return;
  await prisma.communityTask.createMany({
    data: missing.map((seed) => ({
      code: seed.code,
      name: seed.name,
      points: seed.points,
      active: true,
      sortOrder: seed.sortOrder,
      requiresNote: seed.requiresNote,
      scope: seed.scope,
      detail: seed.detail,
    })),
    skipDuplicates: true,
  });
}

export async function saveCommunityTasks(patches: CatalogPatch[]) {
  const existing = await listCommunityTasks();
  const normalized = normalizeCatalogPatch(
    patches,
    existing.map((task) => task.id),
  );
  if (!normalized.ok) throw new CommunityError(400, normalized.message);
  await prisma.$transaction(
    normalized.patches.map((patch) =>
      prisma.communityTask.update({
        where: { id: patch.id },
        data: {
          name: patch.name,
          points: patch.points,
          active: patch.active,
          sortOrder: patch.sortOrder,
        },
      }),
    ),
  );
  return listCommunityTasks();
}

export async function saveMatchTaskMarks(input: {
  matchId: string;
  marks: TaskToggle[];
  actorId: string;
  teamId?: string;
}) {
  const match = await loadMatch(input.matchId);
  if (input.teamId && match.homeTeamId !== input.teamId && match.awayTeamId !== input.teamId) {
    throw new CommunityError(403, "Partida de outro time.");
  }
  await assertMonthOpen(match.date);
  const monthKey = currentMonthKey(match.date);
  const [players, catalog, existingTasks] = await Promise.all([
    eligiblePlayers(match, input.teamId),
    listCommunityTasks(),
    prisma.communityScoreEntry.findMany({
      where: { matchId: match.id, kind: "task", reversedAt: null },
      select: { playerId: true, taskId: true },
    }),
  ]);
  const monthTasks = await monthScopedEntries(
    catalog,
    players.map((player) => player.playerId),
    monthKey,
  );
  const prepared = prepareMatchTaskMarks({
    matchId: match.id,
    monthKey,
    marks: input.marks,
    catalog,
    allowedPlayerIds: new Set(players.map((player) => player.playerId)),
    actor: input.teamId ? { role: "captain", teamId: input.teamId } : { role: "admin" },
    playerTeamIds: new Map(players.map((player) => [player.playerId, player.teamId])),
    matchTeamIds: { homeTeamId: match.homeTeamId, awayTeamId: match.awayTeamId },
    alreadyActive: new Set(
      [...existingTasks, ...monthTasks]
        .filter((entry) => entry.taskId)
        .map((entry) => `${entry.playerId}:${entry.taskId}`),
    ),
  });
  if (!prepared.ok) throw new CommunityError(prepared.status, prepared.message);

  await prisma.$transaction(async (tx) => {
    for (const mark of prepared.marks) {
      await applyTaskMark(tx, {
        match,
        actorId: input.actorId,
        playerId: mark.playerId,
        taskId: mark.taskId,
        points: mark.points,
        active: mark.active,
        note: mark.note,
        referenceKey: mark.referenceKey,
        occurredAt: match.date,
      });
    }
  });
  return getMatchMarks(input.matchId, input.teamId);
}

export async function grantMonthTask(input: {
  taskId: string;
  playerId: string;
  note?: string | null;
  monthKey: string;
  actorId: string;
}) {
  if (!isMonthKey(input.monthKey)) throw new CommunityError(400, "Mês inválido.");
  if (input.monthKey > currentMonthKey()) {
    throw new CommunityError(400, "Não dá para lançar em um mês que ainda não começou.");
  }
  const player = await prisma.player.findUnique({
    where: { id: input.playerId },
    select: { id: true },
  });
  if (!player) throw new CommunityError(404, "Jogador não encontrado.");
  const catalog = await listCommunityTasks();
  const prepared = prepareMonthTask({
    task: catalog.find((task) => task.id === input.taskId),
    playerId: input.playerId,
    note: input.note,
    monthKey: input.monthKey,
  });
  if (!prepared.ok) throw new CommunityError(400, prepared.message);
  const occurredAt = occurredAtForMonth(input.monthKey);
  await assertMonthOpen(occurredAt);
  const kind = toKind("task");
  const existing = await prisma.communityScoreEntry.findUnique({
    where: { kind_referenceKey: { kind, referenceKey: prepared.referenceKey } },
  });
  if (!existing) {
    return prisma.communityScoreEntry.create({
      data: {
        playerId: input.playerId,
        kind,
        points: prepared.points,
        taskId: prepared.taskId,
        referenceKey: prepared.referenceKey,
        automatic: false,
        note: prepared.note,
        createdById: input.actorId,
        occurredAt,
      },
      select: { id: true, points: true, note: true },
    });
  }
  return prisma.communityScoreEntry.update({
    where: { id: existing.id },
    data: {
      points: prepared.points,
      taskId: prepared.taskId,
      note: prepared.note,
      createdById: input.actorId,
      reversedAt: null,
      reversedById: null,
    },
    select: { id: true, points: true, note: true },
  });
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
      const council = input.allowBonus ? mark.council : undefined;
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

async function applyTaskMark(
  tx: Tx,
  input: {
    playerId: string;
    actorId: string;
    taskId: string;
    points: number;
    active: boolean;
    note: string | null;
    referenceKey: string;
    occurredAt: Date;
    match?: MatchSide | null;
  },
) {
  const kind = toKind("task");
  const row = await tx.communityScoreEntry.findUnique({
    where: { kind_referenceKey: { kind, referenceKey: input.referenceKey } },
  });
  const siblings = input.match
    ? await tx.communityScoreEntry.findMany({
        where: {
          playerId: input.playerId,
          taskId: input.taskId,
          matchId: input.match.id,
          kind,
          reversedAt: null,
        },
      })
    : [];
  const action = taskSaveAction({
    active: input.active,
    canonicalLive: Boolean(row && !row.reversedAt),
    otherLive: siblings.filter((entry) => entry.referenceKey !== input.referenceKey).length,
  });
  if (action === "reverse") {
    const targets = new Map<string, { id: string; referenceKey: string | null }>();
    if (row && !row.reversedAt) targets.set(row.id, row);
    for (const entry of siblings) targets.set(entry.id, entry);
    for (const target of targets.values()) {
      const key = target.referenceKey ?? input.referenceKey;
      await tx.communityScoreEntry.update({
        where: { id: target.id },
        data: {
          reversedAt: new Date(),
          reversedById: input.actorId,
          referenceKey: `${key}:rev:${target.id}`,
        },
      });
    }
    return;
  }
  if (action === "keep") return;
  const data = {
    points: input.points,
    note: input.note,
    taskId: input.taskId,
    createdById: input.actorId,
    occurredAt: input.occurredAt,
    reversedAt: null,
    reversedById: null,
  };
  if (action === "update" && row) {
    await tx.communityScoreEntry.update({
      where: { id: row.id },
      data,
    });
    return;
  }
  if (row) {
    await tx.communityScoreEntry.update({
      where: { id: row.id },
      data,
    });
    return;
  }
  await tx.communityScoreEntry.create({
    data: {
      playerId: input.playerId,
      kind,
      matchId: input.match?.id ?? null,
      referenceKey: input.referenceKey,
      automatic: false,
      ...data,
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
    select: { id: true, registrationStatus: true },
  });
  if (!player || player.registrationStatus !== "approved") {
    throw new CommunityError(404, "Jogador não encontrado.");
  }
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
      task: { select: { name: true } },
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
      kindLabel: entry.task?.name ?? KIND_LABEL[asKind(entry.kind)],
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
      select: { id: true, registrationStatus: true },
    });
    if (!referred || referred.registrationStatus !== "approved") {
      throw new CommunityError(400, "Jogador indicado não encontrado.");
    }
  }
  const referrer = await prisma.player.findUnique({
    where: { id: input.referrerPlayerId },
    select: { id: true, registrationStatus: true },
  });
  if (!referrer || referrer.registrationStatus !== "approved") {
    throw new CommunityError(400, "Jogador que indicou não encontrado.");
  }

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
    select: { id: true, name: true, registrationStatus: true },
  });
  if (!player || player.registrationStatus !== "approved") {
    throw new CommunityError(400, "Jogador indicado não encontrado.");
  }
  const playedMatchId = await findPlayedMatch(playerId);
  if (!playedMatchId) {
    throw new CommunityError(
      400,
      "O indicado ainda não jogou uma partida. A aprovação fica para quando ele entrar em campo.",
    );
  }
  const [settings, tasks] = await Promise.all([getSettings().then(settingsOf), listCommunityTasks()]);
  const guest = tasks.find((task) => task.code === "paying_guest" && task.active);
  const points = guest?.points ?? settings.referralPoints;
  const now = new Date();
  await assertMonthOpen(now);
  const alreadyOnMatch = guest
    ? await prisma.communityScoreEntry.findFirst({
        where: {
          playerId: referral.referrerPlayerId,
          taskId: guest.id,
          matchId: playedMatchId,
          kind: "task",
          reversedAt: null,
        },
        select: { id: true },
      })
    : null;
  const granted = alreadyOnMatch
    ? "exists"
    : await grantAutomatic({
        playerId: referral.referrerPlayerId,
        kind: guest ? "task" : "referral",
        points,
        taskId: guest?.id ?? null,
        referenceKey: guest
          ? taskReferenceKey(guest.code, playedMatchId, referral.referrerPlayerId)
          : `referral:${referral.id}`,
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
  return { ok: true, points };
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
  const reason = `Isenção Comunidade SFL — campeão de ${monthLabel(monthKey)}`;
  let waived = false;
  let chargeId: string | null = null;
  let prizeNote = `Isenção registrada na mensalidade de ${monthLabel(prizeMonth)}.`;
  try {
    const result = await waivePlayerMonth(actor, {
      playerId: leader.playerId,
      month: prizeMonth,
      reason,
    });
    chargeId = result.chargeId;
    waived = waiverChangesMonth(result.state);
    if (!waived) {
      prizeNote = `Prêmio registrado. A mensalidade de ${monthLabel(prizeMonth)} já estava paga, então a isenção não foi aplicada. Se o valor não for devido, faça o estorno manual no Asaas.`;
    }
  } catch (error) {
    if (error instanceof BillingError) throw new CommunityError(error.statusCode, error.message);
    throw error;
  }

  try {
    return await prisma.communityMonthClose.create({
      data: {
        monthKey,
        championPlayerId: leader.playerId,
        championName: leader.name,
        championNickname: leader.nickname,
        championPoints: leader.points,
        tieBreakPoints: leader.tieBreakPoints,
        prizeMonth,
        billingChargeId: chargeId,
        waived,
        prizeNote,
        closedById: actor.id,
      },
    });
  } catch (error) {
    if (isUniqueConstraint(error)) {
      throw new CommunityError(409, "Este mês já foi fechado.");
    }
    throw error;
  }
}

export async function playerIdForUser(userId: string): Promise<string | null> {
  const player = await prisma.player.findFirst({
    where: { userId },
    select: { id: true },
  });
  return player?.id ?? null;
}
