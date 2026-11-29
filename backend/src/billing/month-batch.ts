import { randomUUID } from "node:crypto";
import { prisma } from "../core/prisma.js";
import { writeAudit } from "../services/audit.js";
import { nationalMobileDigits } from "../services/phone.js";
import { AsaasApiError } from "./asaas-client.js";
import {
  centsToReais,
  chargeWriteFromPayment,
  deriveAccountStatus,
  isMonthKey,
  isValidCpf,
  saoPauloDate,
} from "./domain.js";
import { planMonthCharge, type MonthChargeExisting } from "./month-plan.js";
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

function existingOf(charges: ChargeRow[]): MonthChargeExisting {
  const live = charges.filter((charge) => charge.status !== "canceled");
  if (live.some((charge) => charge.waivedAt)) return "waived";
  if (
    live.some(
      (charge) =>
        !charge.waivedAt &&
        (charge.status === "received" || charge.status === "confirmed"),
    )
  ) {
    return "paid";
  }
  if (live.some((charge) => charge.status === "pending" || charge.status === "overdue")) {
    return "open";
  }
  return "none";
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

      const base = {
        customer: ensured.customerId,
        value: centsToReais(settings.monthlyAmountCents),
        dueDate,
        description: `Mensalidade SFL ${month}`,
        externalReference: player.id,
      };
      let usedCard = false;
      let payment;
      if (plan.method === "CREDIT_CARD" && billing.creditCardToken) {
        try {
          payment = await ensured.client.createPayment({
            ...base,
            billingType: "CREDIT_CARD",
            creditCardToken: billing.creditCardToken,
            remoteIp: remoteIp || "127.0.0.1",
          });
          usedCard = true;
        } catch (error) {
          if (!(error instanceof AsaasApiError)) throw error;
          payment = await ensured.client.createPayment({
            ...base,
            billingType: "PIX",
          });
        }
      } else {
        payment = await ensured.client.createPayment({
          ...base,
          billingType: "PIX",
        });
      }

      const repo = createPrismaBillingRepository();
      await repo.upsertCharge(
        chargeWriteFromPayment({
          playerId: player.id,
          kind: "subscription",
          seasonId: null,
          payment,
          today,
        }),
      );
      const listed = await repo.listSubscriptionCharges(player.id);
      await repo.setAccountStatus(player.id, deriveAccountStatus(listed, today));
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
  const existing = await prisma.billingCharge.findFirst({
    where: {
      playerBillingId: billing.id,
      kind: "subscription",
      referenceMonth: input.month,
      status: { not: "canceled" },
    },
    orderBy: { dueDate: "desc" },
  });
  if (existing?.waivedAt) {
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
      data: { waivedAt: now, waiverReason: reason },
    });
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
