import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "../core/prisma.js";

type Db = PrismaClient | Prisma.TransactionClient;

export async function fulfillOpenManualSuspensions(
  db: Db,
  seasonId: string,
  playerId: string,
) {
  await db.manualSuspension.updateMany({
    where: { seasonId, playerId, fulfilledAt: null },
    data: { fulfilledAt: new Date() },
  });
}

export async function createManualSuspension(input: {
  seasonId: string;
  playerId: string;
  teamId?: string | null;
  reason: string;
  games: number;
}) {
  const roster = await prisma.seasonRoster.findUnique({
    where: { seasonId_playerId: { seasonId: input.seasonId, playerId: input.playerId } },
    select: { teamId: true },
  });
  return prisma.manualSuspension.create({
    data: {
      seasonId: input.seasonId,
      playerId: input.playerId,
      teamId: input.teamId ?? roster?.teamId ?? null,
      reason: input.reason.trim(),
      games: input.games,
    },
  });
}
