import { prisma } from "../core/prisma.js";
import { getSettings, grantAutomatic, dropAutomatic, settingsOf } from "./ledger.js";
import { dueDateKickoffCutoff, nextKickoffOnOrAfter, paidBeforeNextRound } from "./ranking.js";

/**
 * +2 quando a mensalidade ou a multa é quitada antes da próxima rodada do time.
 * Idempotente pela cobrança. Isenção e pagamento atrasado não pontuam.
 */
export async function awardPaidOnTimeForChargeId(
  chargeId: string,
): Promise<"created" | "exists" | "skipped"> {
  const charge = await prisma.billingCharge.findUnique({
    where: { id: chargeId },
    include: { playerBilling: { select: { playerId: true } } },
  });
  if (!charge) return "skipped";

  const referenceKey = `charge:${charge.id}`;
  const paid =
    !charge.waivedAt &&
    Boolean(charge.paidAt) &&
    (charge.status === "received" || charge.status === "confirmed");
  if (!paid || !charge.paidAt) {
    await dropAutomatic("paid_on_time", referenceKey);
    return "skipped";
  }

  const playerId = charge.playerBilling.playerId;
  const teamId = await teamIdForPlayer(playerId);
  const nextKickoff = teamId
    ? await nextKickoffForTeam(teamId, charge.dueDate)
    : null;
  if (!paidBeforeNextRound(charge.paidAt, nextKickoff)) {
    await dropAutomatic("paid_on_time", referenceKey);
    return "skipped";
  }

  const settings = settingsOf(await getSettings());
  const note =
    charge.kind === "suspension_fine"
      ? "Multa quitada antes da próxima rodada"
      : "Mensalidade quitada antes da próxima rodada";
  return grantAutomatic({
    playerId,
    kind: "paid_on_time",
    points: settings.paidOnTimePoints,
    referenceKey,
    occurredAt: charge.paidAt,
    note,
  });
}

async function teamIdForPlayer(playerId: string): Promise<string | null> {
  const current = await prisma.seasonRoster.findFirst({
    where: { playerId, teamId: { not: null }, season: { isCurrent: true } },
    select: { teamId: true },
  });
  if (current?.teamId) return current.teamId;
  const latest = await prisma.seasonRoster.findFirst({
    where: { playerId, teamId: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { teamId: true },
  });
  return latest?.teamId ?? null;
}

async function nextKickoffForTeam(teamId: string, dueDate: Date): Promise<Date | null> {
  const cutoff = dueDateKickoffCutoff(dueDate);
  const dueDayUtc = new Date(`${dueDate.toISOString().slice(0, 10)}T00:00:00.000Z`);
  const [timed, dateOnly] = await Promise.all([
    prisma.match.findFirst({
      where: {
        hasKickoffTime: true,
        date: { gte: cutoff },
        status: { notIn: ["postponed", "abandoned", "cancelled"] },
        OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }],
      },
      orderBy: { date: "asc" },
      select: { date: true },
    }),
    prisma.match.findFirst({
      where: {
        hasKickoffTime: false,
        date: { gte: dueDayUtc },
        status: { notIn: ["postponed", "abandoned", "cancelled"] },
        OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }],
      },
      orderBy: { date: "asc" },
      select: { date: true },
    }),
  ]);
  return nextKickoffOnOrAfter(dueDate, [
    ...(timed ? [{ date: timed.date, hasKickoffTime: true }] : []),
    ...(dateOnly ? [{ date: dateOnly.date, hasKickoffTime: false }] : []),
  ]);
}
