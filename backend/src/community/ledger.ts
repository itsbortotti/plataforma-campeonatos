import { CommunityScoreKind, Prisma } from "@prisma/client";
import { prisma } from "../core/prisma.js";
import { currentMonthKey } from "../billing/domain.js";
import type { ScoreKind, ScoreSettings } from "./ranking.js";

export class CommunityError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function isUniqueConstraint(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
  );
}

export async function getSettings() {
  return prisma.communityScoreSettings.upsert({
    where: { id: "default" },
    update: {},
    create: { id: "default" },
  });
}

export function settingsOf(row: {
  onTimePoints: number;
  latePoints: number;
  paidOnTimePoints: number;
  ratingVotePoints: number;
  ratingVoteDeadlineHours: number;
  referralPoints: number;
  helpLowPoints: number;
  helpHighPoints: number;
  helpCapPerMatch: number;
  presencePoints: number;
  noShowPoints: number;
  councilBonusPoints: number;
}): ScoreSettings {
  return {
    onTimePoints: row.onTimePoints,
    latePoints: row.latePoints,
    paidOnTimePoints: row.paidOnTimePoints,
    ratingVotePoints: row.ratingVotePoints,
    ratingVoteDeadlineHours: row.ratingVoteDeadlineHours,
    referralPoints: row.referralPoints,
    helpLowPoints: row.helpLowPoints,
    helpHighPoints: row.helpHighPoints,
    helpCapPerMatch: row.helpCapPerMatch,
    presencePoints: row.presencePoints,
    noShowPoints: row.noShowPoints,
    councilBonusPoints: row.councilBonusPoints,
  };
}

export async function isMonthClosed(monthKey: string): Promise<boolean> {
  const row = await prisma.communityMonthClose.findUnique({
    where: { monthKey },
    select: { id: true },
  });
  return Boolean(row);
}

export async function assertMonthOpen(occurredAt: Date) {
  const monthKey = currentMonthKey(occurredAt);
  if (await isMonthClosed(monthKey)) {
    throw new CommunityError(409, "Esse mês da Comunidade SFL já foi fechado.");
  }
}

const kindMap: Record<ScoreKind, CommunityScoreKind> = {
  on_time: "on_time",
  late: "late",
  paid_on_time: "paid_on_time",
  rating_vote: "rating_vote",
  referral: "referral",
  help: "help",
  presence: "presence",
  no_show: "no_show",
  council_bonus: "council_bonus",
  task: "task",
};

export function toKind(kind: ScoreKind): CommunityScoreKind {
  return kindMap[kind];
}

/**
 * Lançamento automático. A chave (tipo + referência) impede ponto duplicado.
 * Se o admin já estornou, a chave permanece e o ponto não volta.
 */
export async function grantAutomatic(input: {
  playerId: string;
  kind: ScoreKind;
  points: number;
  referenceKey: string;
  matchId?: string | null;
  taskId?: string | null;
  occurredAt: Date;
  note?: string | null;
}): Promise<"created" | "exists" | "skipped"> {
  const kind = toKind(input.kind);
  const existing = await prisma.communityScoreEntry.findUnique({
    where: { kind_referenceKey: { kind, referenceKey: input.referenceKey } },
    select: { id: true },
  });
  if (existing) return "exists";
  if (await isMonthClosed(currentMonthKey(input.occurredAt))) return "skipped";

  try {
    await prisma.communityScoreEntry.create({
      data: {
        playerId: input.playerId,
        kind,
        points: input.points,
        referenceKey: input.referenceKey,
        automatic: true,
        matchId: input.matchId ?? null,
        taskId: input.taskId ?? null,
        occurredAt: input.occurredAt,
        note: input.note ?? null,
      },
    });
    return "created";
  } catch (error) {
    if (isUniqueConstraint(error)) return "exists";
    throw error;
  }
}

/**
 * Tira um automático cuja referência deixou de valer (estorno, atraso, isenção).
 * Estorno feito pelo admin (reversedById) segura a chave para o webhook não relançar.
 */
export async function dropAutomatic(kind: ScoreKind, referenceKey: string) {
  const row = await prisma.communityScoreEntry.findUnique({
    where: { kind_referenceKey: { kind: toKind(kind), referenceKey } },
  });
  if (!row || row.reversedAt) return;
  if (await isMonthClosed(currentMonthKey(row.occurredAt))) return;
  await prisma.communityScoreEntry.update({
    where: { id: row.id },
    data: {
      reversedAt: new Date(),
      referenceKey: `${referenceKey}:rev:${row.id}`,
    },
  });
}
