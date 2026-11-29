import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../core/prisma.js";
import { writeAudit } from "../services/audit.js";
import { nationalMobileDigits } from "../services/phone.js";
import {
  AsaasApiError,
  createAsaasClient,
  type AsaasClient,
  type AsaasPayment,
} from "./asaas-client.js";
import { readAsaasConfig } from "./asaas-config.js";
import {
  centsToReais,
  chargeWriteFromPayment,
  deriveAccountStatus,
  isMonthKey,
  isValidCpf,
  saoPauloDate,
} from "./domain.js";
import {
  isCollectibleAsaasPayment,
  monthPaymentReference,
  monthReserveId,
  monthSlotOf,
  pickReusablePayment,
  planMonthCharge,
  shouldCancelOrphanPayment,
  type MonthChargeExisting,
} from "./month-plan.js";
import { createPrismaBillingRepository } from "./prisma-repo.js";
import {
  BillingError,
  ensureBillingCustomer,
  getOrCreateSettings,
  type BillingActor,
} from "./service.js";

type ChargeRow = {
  status: string;
  waivedAt: Date | null;
};

const STALE_RESERVE_MS = 2 * 60 * 1000;

function isUniqueConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/**
 * Reserva a vaga do mês antes de falar com o Asaas.
 * A segunda tentativa esbarra no índice e não abre outra fatura.
 */
async function claimMonthSlot(input: {
  billingId: string;
  month: string;
  valueCents: number;
  dueDate: string;
}): Promise<{ chargeId: string; reserveId: string } | "busy" | "waived"> {
  const reserveId = monthReserveId(input.billingId, input.month);
  const rows = await prisma.billingCharge.findMany({
    where: {
      playerBillingId: input.billingId,
      kind: "subscription",
      referenceMonth: input.month,
      OR: [
        { waivedAt: { not: null } },
        { status: { notIn: ["canceled", "refunded"] } },
      ],
    },
  });
  if (rows.some((row) => row.waivedAt)) return "waived";
  const live = rows[0] ?? null;
  const reservation =
    live !== null &&
    (live.asaasPaymentId === reserveId || live.asaasPaymentId.startsWith(`${reserveId}:claim:`));
  if (live && !reservation) return "busy";
  if (!live) {
    try {
      const created = await prisma.billingCharge.create({
        data: {
          playerBillingId: input.billingId,
          asaasPaymentId: reserveId,
          kind: "subscription",
          referenceMonth: input.month,
          valueCents: input.valueCents,
          status: "pending",
          billingType: "PIX",
          dueDate: new Date(`${input.dueDate}T00:00:00.000Z`),
          settlementSource: "asaas",
        },
      });
      return { chargeId: created.id, reserveId };
    } catch (error) {
      if (isUniqueConflict(error)) return "busy";
      throw error;
    }
  }
  const staleBefore = new Date(Date.now() - STALE_RESERVE_MS);
  if (live.updatedAt > staleBefore) return "busy";
  const claimId = `${reserveId}:claim:${randomUUID()}`;
  const claimed = await prisma.billingCharge.updateMany({
    where: {
      id: live.id,
      asaasPaymentId: live.asaasPaymentId,
      waivedAt: null,
    },
    data: { asaasPaymentId: claimId },
  });
  if (claimed.count !== 1) return "busy";
  return { chargeId: live.id, reserveId: claimId };
}

async function releaseReservation(chargeId: string, reserveId: string) {
  await prisma.billingCharge.deleteMany({
    where: { id: chargeId, asaasPaymentId: reserveId, waivedAt: null },
  });
}

async function findReusableMonthPayment(
  client: AsaasClient,
  reference: string,
): Promise<AsaasPayment | null> {
  const listed = await client.listPayments({ externalReference: reference, limit: 10 });
  return pickReusablePayment(listed.data ?? []);
}

async function keepReservedPayment(input: {
  client: AsaasClient;
  slot: { chargeId: string; reserveId: string };
  payment: AsaasPayment;
  playerId: string;
  today: string;
  createdHere: boolean;
}): Promise<"saved" | "lost" | "waived"> {
  const swapped = await prisma.billingCharge.updateMany({
    where: {
      id: input.slot.chargeId,
      asaasPaymentId: input.slot.reserveId,
      waivedAt: null,
    },
    data: { asaasPaymentId: input.payment.id },
  });
  if (swapped.count !== 1) {
    const current = await prisma.billingCharge.findUnique({
      where: { id: input.slot.chargeId },
      select: { waivedAt: true },
    });
    const ownedElsewhere = await prisma.billingCharge.findFirst({
      where: {
        asaasPaymentId: input.payment.id,
        NOT: { id: input.slot.chargeId },
      },
      select: { id: true },
    });
    if (
      isCollectibleAsaasPayment(input.payment.id) &&
      shouldCancelOrphanPayment({
        createdHere: input.createdHere,
        waived: Boolean(current?.waivedAt),
        ownedElsewhere: Boolean(ownedElsewhere),
      })
    ) {
      try {
        await input.client.deletePayment(input.payment.id);
      } catch (error) {
        if (!(error instanceof AsaasApiError)) throw error;
      }
    }
    if (current?.waivedAt) return "waived";
    await releaseReservation(input.slot.chargeId, input.slot.reserveId);
    return "lost";
  }
  const repo = createPrismaBillingRepository();
  await repo.upsertCharge(
    chargeWriteFromPayment({
      playerId: input.playerId,
      kind: "subscription",
      seasonId: null,
      payment: input.payment,
      today: input.today,
    }),
  );
  const listed = await repo.listSubscriptionCharges(input.playerId);
  await repo.setAccountStatus(input.playerId, deriveAccountStatus(listed, input.today));
  return "saved";
}

/** Lê o id depois da isenção, para não cancelar a reserva e deixar o Pix novo vivo. */
async function cancelWaivedInvoice(chargeId: string) {
  const fresh = await prisma.billingCharge.findUnique({
    where: { id: chargeId },
    select: {
      asaasPaymentId: true,
      status: true,
      waivedAt: true,
      referenceMonth: true,
      playerBilling: { select: { playerId: true } },
    },
  });
  if (!fresh?.waivedAt) return;
  if (fresh.status !== "canceled" && fresh.status !== "refunded") {
    await cancelCollectiblePayment(fresh.asaasPaymentId);
  }
  if (!fresh.referenceMonth) return;
  const config = readAsaasConfig();
  if (!config) return;
  const client = createAsaasClient(config);
  const reference = monthPaymentReference(
    fresh.playerBilling.playerId,
    fresh.referenceMonth,
  );
  let listed;
  try {
    listed = await client.listPayments({ externalReference: reference, limit: 10 });
  } catch (error) {
    if (error instanceof AsaasApiError) return;
    throw error;
  }
  for (const payment of listed.data ?? []) {
    if (!payment.id || payment.id === fresh.asaasPaymentId) continue;
    const owned = await prisma.billingCharge.findUnique({
      where: { asaasPaymentId: payment.id },
      select: { waivedAt: true },
    });
    if (owned && !owned.waivedAt) continue;
    try {
      await client.deletePayment(payment.id);
    } catch (error) {
      if (error instanceof AsaasApiError) continue;
      throw error;
    }
  }
}

/** Cancela a fatura no Asaas. Sem isso o Pix continua pagável depois da isenção. */
export async function cancelCollectiblePayment(paymentId: string) {
  if (!isCollectibleAsaasPayment(paymentId)) return;
  const config = readAsaasConfig();
  if (!config) {
    throw new BillingError(
      409,
      "Esta cobrança ainda está no Asaas e a integração está desligada. Não dá para isentar sem cancelar a fatura.",
    );
  }
  const client = createAsaasClient(config);
  try {
    await client.deletePayment(paymentId);
  } catch (error) {
    if (error instanceof AsaasApiError && error.status === 404) return;
    throw error;
  }
}

function existingOf(charges: ChargeRow[]): MonthChargeExisting {
  return monthSlotOf(charges);
}

export async function generateMonthCharges(
  actor: BillingActor,
  month: string,
  remoteIp: string,
) {
  if (!isMonthKey(month)) throw new BillingError(400, "Mês inválido.");
  const settings = await getOrCreateSettings();
  const today = saoPauloDate();
  const dueDay = String(Math.min(28, Math.max(1, settings.dueDay))).padStart(2, "0");
  const dueDate = `${month}-${dueDay}`;
  const players = await prisma.player.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    include: { billing: true },
  });

  const items: Array<{
    playerId: string;
    name: string;
    outcome: "created" | "skipped" | "failed";
    message: string;
  }> = [];

  for (const player of players) {
    const charges = player.billing
      ? await prisma.billingCharge.findMany({
          where: {
            playerBillingId: player.billing.id,
            kind: "subscription",
            referenceMonth: month,
          },
          select: { status: true, waivedAt: true },
        })
      : [];
    const plan = planMonthCharge({
      hasName: player.name.trim().length >= 2,
      hasPhone: Boolean(nationalMobileDigits(player.phone)),
      autoChargeCard: Boolean(player.billing?.autoChargeCard),
      hasToken: Boolean(player.billing?.creditCardToken),
      existing: existingOf(charges),
    });
    if (plan.action === "skip") {
      items.push({
        playerId: player.id,
        name: player.name,
        outcome: "skipped",
        message: plan.reason,
      });
      continue;
    }

    try {
      const phone = nationalMobileDigits(player.phone);
      let billing =
        player.billing ??
        (await prisma.playerBilling.create({
          data: { playerId: player.id, mobilePhone: phone },
        }));
      const cpf = billing.cpf && isValidCpf(billing.cpf) ? billing.cpf : "";
      const ensured = await ensureBillingCustomer({
        playerId: player.id,
        name: player.name,
        email: player.email,
        cpf,
        mobilePhone: phone,
        customerId: billing.asaasCustomerId,
      });
      if (billing.asaasCustomerId !== ensured.customerId || billing.mobilePhone !== phone) {
        billing = await prisma.playerBilling.update({
          where: { id: billing.id },
          data: { asaasCustomerId: ensured.customerId, mobilePhone: phone },
        });
      }

      const slot = await claimMonthSlot({
        billingId: billing.id,
        month,
        valueCents: settings.monthlyAmountCents,
        dueDate,
      });
      if (slot === "busy" || slot === "waived") {
        items.push({
          playerId: player.id,
          name: player.name,
          outcome: "skipped",
          message: slot === "waived" ? "Este mês está isento." : "Já existe cobrança deste mês.",
        });
        continue;
      }

      const reference = monthPaymentReference(player.id, month);
      const base = {
        customer: ensured.customerId,
        value: centsToReais(settings.monthlyAmountCents),
        dueDate,
        description: `Mensalidade SFL ${month}`,
        externalReference: reference,
      };
      let usedCard = false;
      let createdHere = false;
      let payment = await findReusableMonthPayment(ensured.client, reference);
      try {
        if (!payment && plan.method === "CREDIT_CARD" && billing.creditCardToken) {
          try {
            payment = await ensured.client.createPayment({
              ...base,
              billingType: "CREDIT_CARD",
              creditCardToken: billing.creditCardToken,
              remoteIp: remoteIp || "127.0.0.1",
            });
            createdHere = true;
            usedCard = true;
          } catch (error) {
            if (!(error instanceof AsaasApiError)) throw error;
            payment = await findReusableMonthPayment(ensured.client, reference);
            if (payment) {
              usedCard = payment.billingType === "CREDIT_CARD";
            } else {
              payment = await ensured.client.createPayment({
                ...base,
                billingType: "PIX",
              });
              createdHere = true;
            }
          }
        } else if (!payment) {
          payment = await ensured.client.createPayment({
            ...base,
            billingType: "PIX",
          });
          createdHere = true;
        } else {
          usedCard = payment.billingType === "CREDIT_CARD";
        }

        const saved = await keepReservedPayment({
          client: ensured.client,
          slot,
          payment,
          playerId: player.id,
          today,
          createdHere,
        });
        if (saved !== "saved") {
          items.push({
            playerId: player.id,
            name: player.name,
            outcome: "skipped",
            message:
              saved === "waived" ? "Este mês está isento." : "Já existe cobrança deste mês.",
          });
          continue;
        }
        items.push({
          playerId: player.id,
          name: player.name,
          outcome: "created",
          message: usedCard
            ? "Cobrança no cartão salvo."
            : plan.method === "CREDIT_CARD"
              ? "O cartão não passou. Cobrança gerada no Pix."
              : "Cobrança Pix gerada.",
        });
      } catch (error) {
        let recovered: AsaasPayment | null = null;
        let lookupFailed = false;
        try {
          recovered = await findReusableMonthPayment(ensured.client, reference);
        } catch {
          lookupFailed = true;
        }
        if (recovered) {
          const saved = await keepReservedPayment({
            client: ensured.client,
            slot,
            payment: recovered,
            playerId: player.id,
            today,
            createdHere: false,
          });
          if (saved === "saved") {
            items.push({
              playerId: player.id,
              name: player.name,
              outcome: "created",
              message:
                recovered.billingType === "CREDIT_CARD"
                  ? "Cobrança no cartão salvo."
                  : "Cobrança Pix gerada.",
            });
            continue;
          }
          if (saved === "waived") {
            items.push({
              playerId: player.id,
              name: player.name,
              outcome: "skipped",
              message: "Este mês está isento.",
            });
            continue;
          }
        }
        if (error instanceof AsaasApiError && !lookupFailed && !recovered) {
          const current = await prisma.billingCharge.findUnique({
            where: { id: slot.chargeId },
            select: { waivedAt: true },
          });
          if (!current?.waivedAt) {
            await releaseReservation(slot.chargeId, slot.reserveId);
          }
        }
        throw error;
      }
    } catch (error) {
      const message =
        error instanceof AsaasApiError || error instanceof BillingError
          ? error.message
          : "Não foi possível gerar a cobrança.";
      items.push({
        playerId: player.id,
        name: player.name,
        outcome: "failed",
        message,
      });
    }
  }

  const created = items.filter((item) => item.outcome === "created").length;
  const failed = items.filter((item) => item.outcome === "failed").length;
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "create",
    entityType: "billing_charge",
    entityId: month,
    description: `Gerou cobranças de ${month}`,
    details: { created, failed, month },
  });

  return { month, created, failed, items };
}

export async function waivePlayerMonth(
  actor: BillingActor,
  input: { playerId: string; month: string; reason?: string | null },
) {
  if (!isMonthKey(input.month)) throw new BillingError(400, "Mês inválido.");
  const player = await prisma.player.findUnique({ where: { id: input.playerId } });
  if (!player) throw new BillingError(404, "Jogador não encontrado.");
  const settings = await getOrCreateSettings();
  let billing = await prisma.playerBilling.findUnique({ where: { playerId: player.id } });
  if (!billing) {
    billing = await prisma.playerBilling.create({ data: { playerId: player.id } });
  }
  const rows = await prisma.billingCharge.findMany({
    where: {
      playerBillingId: billing.id,
      kind: "subscription",
      referenceMonth: input.month,
    },
    orderBy: { dueDate: "desc" },
  });
  const existing =
    rows.find((row) => row.waivedAt) ??
    rows.find((row) => row.status !== "canceled" && row.status !== "refunded") ??
    null;
  if (existing?.waivedAt) {
    await cancelWaivedInvoice(existing.id);
    return { ok: true, already: true };
  }
  if (
    existing &&
    (existing.status === "received" || existing.status === "confirmed") &&
    !existing.waivedAt
  ) {
    throw new BillingError(409, "Esta mensalidade já está paga. Não dá para isentar.");
  }
  const reason =
    input.reason?.trim() ||
    "Isenção da mensalidade (por exemplo, campeão da Comunidade).";
  const now = new Date();
  const dueDay = String(Math.min(28, Math.max(1, settings.dueDay))).padStart(2, "0");
  if (existing) {
    await prisma.billingCharge.update({
      where: { id: existing.id },
      data: { waivedAt: now, waiverReason: reason, invoiceUrl: null },
    });
    await cancelWaivedInvoice(existing.id);
  } else {
    await prisma.billingCharge.create({
      data: {
        playerBillingId: billing.id,
        asaasPaymentId: `waive_${randomUUID()}`,
        kind: "subscription",
        referenceMonth: input.month,
        valueCents: settings.monthlyAmountCents,
        status: "pending",
        billingType: "PIX",
        dueDate: new Date(`${input.month}-${dueDay}T00:00:00.000Z`),
        waivedAt: now,
        waiverReason: reason,
        settlementSource: "manual",
      },
    });
  }
  const repo = createPrismaBillingRepository();
  const charges = await repo.listSubscriptionCharges(player.id);
  await repo.setAccountStatus(player.id, deriveAccountStatus(charges, saoPauloDate()));
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "update",
    entityType: "billing_charge",
    entityId: player.id,
    description: `Isentou a mensalidade de ${input.month}`,
    details: { playerId: player.id, month: input.month, reason },
  });
  return { ok: true, already: false };
}
