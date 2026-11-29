import {
  BillingChargeKind,
  BillingChargeStatus,
  PlayerBillingStatus,
  Prisma,
} from "@prisma/client";
import { prisma } from "../core/prisma.js";
import { fulfillOpenManualSuspensions } from "../services/manual-suspensions.js";
import type { AccountStatus, ChargeStatus } from "./domain.js";
import {
  monthStateFromRow,
  parseMonthPaymentReference,
  reconcileIncomingPayment,
  type MonthState,
} from "./month-state.js";
import { recordOrphanPayment, resolveOrphanPayment } from "./orphans.js";
import { awardPaidOnTimeForChargeId } from "../community/paid-on-time.js";
import type {
  BillingRepository,
  ChargeSnapshot,
  ChargeWrite,
  SubscriptionChargeRef,
} from "./repository.js";

function isUniqueError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
  );
}

function dateKey(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function parseDateKey(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function parsePaidAt(value: string | null): Date | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T12:00:00.000Z`);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function snapshotFrom(row: {
  asaasPaymentId: string;
  kind: BillingChargeKind;
  status: BillingChargeStatus;
  dueDate: Date;
  seasonId: string | null;
  cardResetId: string | null;
  playerBilling: { playerId: string };
}): ChargeSnapshot {
  return {
    asaasPaymentId: row.asaasPaymentId,
    playerId: row.playerBilling.playerId,
    kind: row.kind,
    status: row.status,
    dueDate: dateKey(row.dueDate),
    seasonId: row.seasonId,
    buyoutApplied: Boolean(row.cardResetId),
  };
}

const chargeInclude = { playerBilling: { select: { playerId: true } } } as const;

function statusFor(state: MonthState, incoming: ChargeStatus): BillingChargeStatus {
  if (state === "paid") return incoming === "confirmed" ? "confirmed" : "received";
  if (state === "canceled") return "canceled";
  if (incoming === "overdue") return "overdue";
  return "pending";
}

async function freePaymentId(paymentId: string, keepId: string) {
  const other = await prisma.billingCharge.findUnique({ where: { asaasPaymentId: paymentId } });
  if (!other || other.id === keepId) return;
  const keeper = await prisma.billingCharge.findUnique({ where: { id: keepId } });
  if (
    keeper &&
    other.kind === "subscription" &&
    other.referenceMonth &&
    other.playerBillingId === keeper.playerBillingId &&
    other.referenceMonth === keeper.referenceMonth
  ) {
    await prisma.billingCharge.delete({ where: { id: other.id } });
    return;
  }
  await prisma.billingCharge.update({
    where: { id: other.id },
    data: { asaasPaymentId: `moved:${other.id}` },
  });
}

async function upsertSubscriptionMonth(
  billingId: string,
  input: ChargeWrite & { referenceMonth: string },
): Promise<ChargeSnapshot> {
  const incomingStatus =
    input.status === "received" || input.status === "confirmed"
      ? "paid"
      : input.status === "canceled" || input.status === "refunded"
        ? "deleted"
        : "open";
  const byPayment = await prisma.billingCharge.findUnique({
    where: { asaasPaymentId: input.asaasPaymentId },
    include: chargeInclude,
  });
  let byMonth = await prisma.billingCharge.findFirst({
    where: {
      playerBillingId: billingId,
      kind: "subscription",
      referenceMonth: input.referenceMonth,
    },
    include: chargeInclude,
  });
  if (byMonth && byPayment && byMonth.id !== byPayment.id && incomingStatus !== "paid") {
    await recordOrphanPayment({
      asaasPaymentId: input.asaasPaymentId,
      playerId: input.playerId,
      referenceMonth: input.referenceMonth,
      status: input.status,
    });
    return snapshotFrom(byMonth);
  }
  if (byMonth && byPayment && byMonth.id !== byPayment.id) {
    await freePaymentId(input.asaasPaymentId, byMonth.id);
  }

  let row = byMonth ?? byPayment;
  const decision = reconcileIncomingPayment({
    local: row ? monthStateFromRow(row) : null,
    localPaymentId: row?.asaasPaymentId ?? null,
    incomingPaymentId: input.asaasPaymentId,
    incomingStatus,
  });
  if ("orphanPaymentId" in decision && decision.orphanPaymentId) {
    await recordOrphanPayment({
      asaasPaymentId: decision.orphanPaymentId,
      playerId: input.playerId,
      referenceMonth: input.referenceMonth,
      status: input.status,
    });
  }
  if (decision.action === "keep") {
    if (!row) throw new Error("BILLING_NOT_FOUND");
    return snapshotFrom(row);
  }

  const state = decision.state;
  const valueCents = input.valueCents > 0 ? input.valueCents : (row?.valueCents ?? 0);
  const data = {
    kind: "subscription" as const,
    referenceMonth: input.referenceMonth,
    valueCents,
    status: statusFor(state, input.status),
    monthState: state,
    billingType: input.billingType,
    dueDate: parseDateKey(input.dueDate),
    paidAt: state === "paid" ? (parsePaidAt(input.paidAt) ?? new Date()) : row?.paidAt ?? null,
    invoiceUrl: state === "paid" || state === "pending" ? input.invoiceUrl : null,
    bankSlipUrl: input.bankSlipUrl,
    externalReference: input.externalReference ?? row?.externalReference ?? null,
    seasonId: input.seasonId ?? row?.seasonId ?? null,
    ...(state === "paid" ? { waivedAt: null, waiverReason: null, settlementSource: "asaas" } : {}),
  };

  if (!row) {
    try {
      const created = await prisma.billingCharge.create({
        data: {
          ...data,
          playerBillingId: billingId,
          asaasPaymentId: input.asaasPaymentId,
          version: 0,
        },
        include: chargeInclude,
      });
      await resolveOrphanPayment(input.asaasPaymentId);
      await awardPaidOnTimeForChargeId(created.id);
      return snapshotFrom(created);
    } catch (error) {
      if (!isUniqueError(error)) throw error;
      byMonth = await prisma.billingCharge.findFirst({
        where: {
          playerBillingId: billingId,
          kind: "subscription",
          referenceMonth: input.referenceMonth,
        },
        include: chargeInclude,
      });
      if (!byMonth) throw error;
      row = byMonth;
    }
  }

  if (row.asaasPaymentId !== input.asaasPaymentId) {
    await freePaymentId(input.asaasPaymentId, row.id);
  }
  const updated = await prisma.billingCharge.updateMany({
    where: { id: row.id, version: row.version },
    data: {
      ...data,
      asaasPaymentId: input.asaasPaymentId,
      version: { increment: 1 },
    },
  });
  const fresh = await prisma.billingCharge.findUnique({
    where: { id: row.id },
    include: chargeInclude,
  });
  if (!fresh) throw new Error("MONTH_STATE_CONFLICT");
  if (updated.count !== 1) {
    const freshState = monthStateFromRow(fresh);
    if (freshState !== "paid" && freshState !== state) throw new Error("MONTH_STATE_CONFLICT");
    return snapshotFrom(fresh);
  }
  await resolveOrphanPayment(fresh.asaasPaymentId);
  await awardPaidOnTimeForChargeId(fresh.id);
  return snapshotFrom(fresh);
}

export function createPrismaBillingRepository(): BillingRepository {
  return {
    async recordEvent(id, event, paymentId) {
      try {
        await prisma.asaasWebhookEvent.create({
          data: { id, event, paymentId },
        });
        return "created";
      } catch (error) {
        if (isUniqueError(error)) return "duplicate";
        throw error;
      }
    },

    async forgetEvent(id) {
      await prisma.asaasWebhookEvent.deleteMany({ where: { id } });
    },

    async findPlayerBySubscription(subscriptionId) {
      const row = await prisma.playerBilling.findUnique({
        where: { asaasSubscriptionId: subscriptionId },
        select: { playerId: true },
      });
      return row?.playerId ?? null;
    },

    async findPlayerByCustomer(customerId) {
      const row = await prisma.playerBilling.findUnique({
        where: { asaasCustomerId: customerId },
        select: { playerId: true },
      });
      return row?.playerId ?? null;
    },

    async findPlayerById(playerId) {
      const row = await prisma.playerBilling.findUnique({
        where: { playerId },
        select: { playerId: true },
      });
      return row?.playerId ?? null;
    },

    async upsertCharge(input: ChargeWrite): Promise<ChargeSnapshot> {
      const billing = await prisma.playerBilling.findUnique({
        where: { playerId: input.playerId },
        select: { id: true },
      });
      if (!billing) throw new Error("BILLING_NOT_FOUND");

      const referenceMonth =
        parseMonthPaymentReference(input.externalReference)?.month ?? input.referenceMonth;
      if (input.kind === "subscription" && referenceMonth) {
        return upsertSubscriptionMonth(billing.id, { ...input, referenceMonth });
      }

      const existing = await prisma.billingCharge.findUnique({
        where: { asaasPaymentId: input.asaasPaymentId },
        include: { playerBilling: { select: { playerId: true } } },
      });
      const paidIncoming = input.status === "received" || input.status === "confirmed";
      if (existing && monthStateFromRow(existing) === "paid" && !paidIncoming) {
        return snapshotFrom(existing);
      }
      const valueCents =
        input.valueCents > 0 ? input.valueCents : (existing?.valueCents ?? 0);
      const data = {
        playerBillingId: billing.id,
        kind: (existing?.kind ?? input.kind) as BillingChargeKind,
        referenceMonth: input.referenceMonth,
        valueCents,
        status: input.status as BillingChargeStatus,
        billingType: input.billingType,
        dueDate: parseDateKey(input.dueDate),
        paidAt: parsePaidAt(input.paidAt),
        invoiceUrl: input.invoiceUrl,
        bankSlipUrl: input.bankSlipUrl,
        externalReference: input.externalReference ?? existing?.externalReference,
        seasonId: input.seasonId ?? existing?.seasonId ?? null,
      };
      const row = existing
        ? await prisma.billingCharge.update({
            where: { id: existing.id },
            data,
            include: { playerBilling: { select: { playerId: true } } },
          })
        : await prisma.billingCharge.create({
            data: { ...data, asaasPaymentId: input.asaasPaymentId },
            include: { playerBilling: { select: { playerId: true } } },
          });
      await awardPaidOnTimeForChargeId(row.id);
      return snapshotFrom(row);
    },

    async listSubscriptionCharges(playerId): Promise<SubscriptionChargeRef[]> {
      const rows = await prisma.billingCharge.findMany({
        where: {
          kind: "subscription",
          playerBilling: { playerId },
        },
        select: { status: true, dueDate: true, waivedAt: true },
      });
      return rows.map((row) => ({
        kind: "subscription" as const,
        status: (row.waivedAt ? "received" : row.status) as ChargeStatus,
        dueDate: dateKey(row.dueDate),
      }));
    },

    async setAccountStatus(playerId, status: AccountStatus, extra) {
      await prisma.playerBilling.update({
        where: { playerId },
        data: {
          status: status as PlayerBillingStatus,
          ...(extra?.cardLast4 ? { cardLast4: extra.cardLast4 } : {}),
          ...(extra?.cardBrand ? { cardBrand: extra.cardBrand } : {}),
        },
      });
    },

    async clearSubscription(playerId) {
      await prisma.playerBilling.update({
        where: { playerId },
        data: { asaasSubscriptionId: null },
      });
    },

    async suspensionBuyoutEnabled() {
      const settings = await prisma.billingSettings.findUnique({
        where: { id: "default" },
        select: { suspensionBuyoutEnabled: true },
      });
      return settings?.suspensionBuyoutEnabled === true;
    },

    async applySuspensionBuyout({ playerId, seasonId, asaasPaymentId, reason }) {
      return prisma.$transaction(async (tx) => {
        const settings = await tx.billingSettings.findUnique({
          where: { id: "default" },
        });
        if (!settings?.suspensionBuyoutEnabled) return "skipped" as const;

        const charge = await tx.billingCharge.findUnique({
          where: { asaasPaymentId },
        });
        if (!charge || charge.kind !== "suspension_fine") return "skipped" as const;
        if (charge.cardResetId) return "already" as const;
        if (charge.status !== "received" && charge.status !== "confirmed") {
          return "skipped" as const;
        }

        const season = await tx.season.findUnique({
          where: { id: seasonId },
          select: { id: true },
        });
        if (!season) return "skipped" as const;

        const reset = await tx.cardReset.create({
          data: {
            seasonId,
            playerId,
            yellowCleared: 0,
            redCleared: 0,
            clearsPending: true,
            reason: reason ?? "Pagou a multa de suspensão no Asaas",
          },
        });
        await tx.billingCharge.update({
          where: { id: charge.id },
          data: { cardResetId: reset.id, seasonId },
        });
        await fulfillOpenManualSuspensions(tx, seasonId, playerId);
        return "applied" as const;
      });
    },
  };
}
