import { randomUUID } from "node:crypto";
import { Prisma, type BillingCharge } from "@prisma/client";
import { prisma } from "../core/prisma.js";
import { awardPaidOnTimeForChargeId } from "../community/paid-on-time.js";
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
  deriveAccountStatus,
  isMonthKey,
  isValidCpf,
  mapAsaasChargeStatus,
  paidAtFromPayment,
  reaisToCents,
  saoPauloDate,
} from "./domain.js";
import {
  applyMonthEvent,
  asaasPaymentIsPaid,
  decideMonthGeneration,
  decideWaiver,
  isAsaasPaymentId,
  monthPaymentReference,
  monthStateFromRow,
  paidWaiverReply,
  type MonthEvent,
  type MonthState,
} from "./month-state.js";
import { recordOrphanPayment, resolveOrphanPayment } from "./orphans.js";
import { createPrismaBillingRepository } from "./prisma-repo.js";
import {
  BillingError,
  ensureBillingCustomer,
  getOrCreateSettings,
  type BillingActor,
} from "./service.js";

type ChargeRow = BillingCharge;

const PAID_REMOTE_WARNING =
  "Esta mensalidade já foi paga no Asaas. A isenção não foi aplicada. Se o valor não for devido, faça o estorno manual.";

function isUniqueConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function localPaymentId(billingId: string, month: string): string {
  return `local:${billingId}:${month}`;
}

async function findMonthRow(billingId: string, month: string): Promise<ChargeRow | null> {
  return prisma.billingCharge.findFirst({
    where: {
      playerBillingId: billingId,
      kind: "subscription",
      referenceMonth: month,
    },
  });
}

async function refreshAccount(playerId: string) {
  const repo = createPrismaBillingRepository();
  const charges = await repo.listSubscriptionCharges(playerId);
  await repo.setAccountStatus(playerId, deriveAccountStatus(charges, saoPauloDate()));
}

async function listMonthPayments(client: AsaasClient, playerId: string, month: string) {
  const references = [monthPaymentReference(playerId, month), `sub:${playerId}:${month}`];
  const byId = new Map<string, AsaasPayment>();
  for (const reference of references) {
    const listed = await client.listPayments({ externalReference: reference, limit: 20 });
    for (const payment of listed.data ?? []) {
      if (payment.id) byId.set(payment.id, payment);
    }
  }
  return [...byId.values()];
}

async function remotePicture(
  client: AsaasClient,
  paymentId: string,
): Promise<"missing" | "open" | "paid"> {
  try {
    const payment = await client.getPayment(paymentId);
    if (payment.deleted) return "missing";
    if (asaasPaymentIsPaid(payment.status, payment.deleted)) return "paid";
    return "open";
  } catch (error) {
    if (error instanceof AsaasApiError && error.status === 404) return "missing";
    throw error;
  }
}

/**
 * Só roda na isenção, e só depois de ver que a fatura não está paga.
 * Pagamento confirmado não entra aqui.
 */
async function cancelOpenPayment(
  client: AsaasClient,
  paymentId: string,
): Promise<"missing" | "paid" | "canceled"> {
  const before = await remotePicture(client, paymentId);
  if (before === "paid") return "paid";
  if (before === "missing") return "missing";
  try {
    await client.deletePayment(paymentId);
  } catch (error) {
    if (!(error instanceof AsaasApiError) || error.status !== 404) {
      const afterError = await remotePicture(client, paymentId).catch(() => "open" as const);
      if (afterError === "paid") return "paid";
      if (afterError === "missing") return "missing";
      throw error;
    }
  }
  const after = await remotePicture(client, paymentId);
  if (after === "paid") return "paid";
  if (after === "open") {
    throw new BillingError(
      502,
      "O Asaas não confirmou o cancelamento desta cobrança. A isenção não foi marcada.",
    );
  }
  return "canceled";
}

async function ensurePendingRow(input: {
  billingId: string;
  month: string;
  valueCents: number;
  dueDate: string;
}): Promise<ChargeRow> {
  const existing = await findMonthRow(input.billingId, input.month);
  if (existing) return existing;
  try {
    return await prisma.billingCharge.create({
      data: {
        playerBillingId: input.billingId,
        asaasPaymentId: localPaymentId(input.billingId, input.month),
        kind: "subscription",
        referenceMonth: input.month,
        valueCents: input.valueCents,
        status: "pending",
        monthState: "pending",
        version: 0,
        billingType: "PIX",
        dueDate: new Date(`${input.dueDate}T00:00:00.000Z`),
        externalReference: undefined,
        settlementSource: "asaas",
      },
    });
  } catch (error) {
    if (!isUniqueConflict(error)) throw error;
    const again = await findMonthRow(input.billingId, input.month);
    if (again) return again;
    throw error;
  }
}

async function rememberOrphans(
  payments: AsaasPayment[],
  ids: string[],
  playerId: string,
  month: string,
) {
  const byId = new Map(payments.filter((payment) => payment.id).map((payment) => [payment.id, payment]));
  for (const id of ids) {
    await recordOrphanPayment({
      asaasPaymentId: id,
      playerId,
      referenceMonth: month,
      status: byId.get(id)?.status ?? null,
    });
  }
}

async function writeMonthTransition(input: {
  row: ChargeRow;
  event: MonthEvent;
  payment?: AsaasPayment | null;
  waiverReason?: string | null;
  playerId: string;
}): Promise<{ row: ChargeRow; state: MonthState }> {
  const current = monthStateFromRow(input.row);
  const next = applyMonthEvent(current, input.event);
  if (!next.ok || ((current === "paid" || current === "waived") && next.state === current)) {
    return { row: input.row, state: current };
  }
  const now = new Date();
  const paid = next.state === "paid";
  const payment = input.payment ?? null;
  const today = saoPauloDate(now);
  const mapped = payment
    ? mapAsaasChargeStatus(payment, today)
    : paid
      ? "received"
      : "pending";
  const status = paid ? (mapped === "confirmed" ? "confirmed" : "received") : next.state === "canceled" ? "canceled" : mapped;
  const paidRaw = payment ? paidAtFromPayment(payment, status) : null;
  const paidAt = paid
    ? new Date(paidRaw && /^\d{4}-\d{2}-\d{2}$/.test(paidRaw) ? `${paidRaw}T12:00:00.000Z` : paidRaw || now.toISOString())
    : null;
  const data: Prisma.BillingChargeUpdateManyMutationInput = {
    monthState: next.state,
    version: { increment: 1 },
    status,
    ...(paid
      ? {
          waivedAt: null,
          waiverReason: null,
          paidAt,
          settlementSource: payment ? "asaas" : input.row.settlementSource,
        }
      : {}),
    ...(next.state === "waived"
      ? {
          waivedAt: input.row.waivedAt ?? now,
          waiverReason: input.waiverReason ?? input.row.waiverReason,
          invoiceUrl: null,
          settlementSource: "manual",
        }
      : {}),
    ...(next.state === "canceled" ? { waivedAt: null, invoiceUrl: null } : {}),
    ...(next.state === "pending" ? { waivedAt: null, waiverReason: null } : {}),
  };
  if (payment?.id) {
    data.asaasPaymentId = payment.id;
    data.externalReference = payment.externalReference ?? input.row.externalReference;
    data.invoiceUrl = next.state === "waived" || next.state === "canceled" ? null : payment.invoiceUrl ?? null;
    data.bankSlipUrl = payment.bankSlipUrl ?? null;
    data.billingType = payment.billingType ?? input.row.billingType;
    const cents = reaisToCents(payment.value ?? 0);
    if (cents > 0) data.valueCents = cents;
  }
  let updated: { count: number };
  try {
    updated = await prisma.billingCharge.updateMany({
      where: { id: input.row.id, version: input.row.version },
      data,
    });
  } catch (error) {
    if (!isUniqueConflict(error) || !payment?.id) throw error;
    await recordOrphanPayment({
      asaasPaymentId: payment.id,
      playerId: input.playerId,
      referenceMonth: input.row.referenceMonth,
      status: payment.status ?? null,
      note: "Esta cobrança chegou junto de outra do mesmo mês e não foi cancelada.",
    });
    const fresh = await prisma.billingCharge.findUnique({ where: { id: input.row.id } });
    if (!fresh) throw error;
    return { row: fresh, state: monthStateFromRow(fresh) };
  }
  if (updated.count !== 1) {
    const fresh = await prisma.billingCharge.findUnique({ where: { id: input.row.id } });
    if (!fresh) throw new BillingError(409, "A mensalidade mudou. Atualize a tela e tente de novo.");
    const freshState = monthStateFromRow(fresh);
    if (freshState === next.state || freshState === "paid") {
      return { row: fresh, state: freshState };
    }
    throw new BillingError(409, "A mensalidade mudou. Atualize a tela e tente de novo.");
  }
  const saved = await prisma.billingCharge.findUniqueOrThrow({ where: { id: input.row.id } });
  if (paid) await awardPaidOnTimeForChargeId(saved.id);
  if (payment?.id && saved.asaasPaymentId === payment.id) {
    await resolveOrphanPayment(payment.id);
  }
  return { row: saved, state: next.state };
}

async function attachListedPayment(input: {
  row: ChargeRow;
  payment: AsaasPayment;
  next: MonthState;
  playerId: string;
}) {
  const state = monthStateFromRow(input.row);
  const event: MonthEvent =
    input.next === "paid" ? "payment_paid" : state === "canceled" ? "reopen" : "payment_open";
  return writeMonthTransition({
    row: input.row,
    event,
    payment: input.payment,
    playerId: input.playerId,
  });
}

export async function generateMonthCharges(
  actor: BillingActor,
  month: string,
  remoteIp: string,
) {
  if (!isMonthKey(month)) throw new BillingError(400, "Mês inválido.");
  const settings = await getOrCreateSettings();
  const dueDay = String(Math.min(28, Math.max(1, settings.dueDay))).padStart(2, "0");
  const dueDate = `${month}-${dueDay}`;
  const players = await prisma.player.findMany({
    where: { isActive: true, registrationStatus: "approved", feeType: "mensalista" },
    orderBy: { name: "asc" },
    include: { billing: true },
  });
  const config = readAsaasConfig();

  const items: Array<{
    playerId: string;
    name: string;
    outcome: "created" | "skipped" | "failed";
    message: string;
  }> = [];

  for (const player of players) {
    try {
      let billing = player.billing;
      const row = billing ? await findMonthRow(billing.id, month) : null;
      const local = row ? monthStateFromRow(row) : null;
      if (local === "paid") {
        items.push({
          playerId: player.id,
          name: player.name,
          outcome: "skipped",
          message: "Este mês já está pago.",
        });
        continue;
      }
      if (!config && local === "waived") {
        items.push({
          playerId: player.id,
          name: player.name,
          outcome: "skipped",
          message: "Este mês está isento.",
        });
        continue;
      }
      if (!config && row) {
        items.push({
          playerId: player.id,
          name: player.name,
          outcome: "skipped",
          message: "Já existe cobrança deste mês.",
        });
        continue;
      }
      if (!config) {
        items.push({
          playerId: player.id,
          name: player.name,
          outcome: "failed",
          message: "Asaas não está configurado.",
        });
        continue;
      }
      const client = createAsaasClient(config);
      const remote = await listMonthPayments(client, player.id, month);
      const decision = decideMonthGeneration({
        local,
        remote: remote.map((payment) => ({
          id: payment.id,
          status: payment.status,
          deleted: payment.deleted,
        })),
      });
      await rememberOrphans(remote, decision.orphans, player.id, month);

      if (decision.action === "skip") {
        items.push({
          playerId: player.id,
          name: player.name,
          outcome: "skipped",
          message:
            decision.reason === "waived"
              ? "Este mês está isento."
              : decision.reason === "canceled"
                ? "Este mês foi cancelado."
                : "Este mês já está pago.",
        });
        continue;
      }

      const chosen =
        decision.action === "attach"
          ? remote.find((payment) => payment.id === decision.paymentId) ?? null
          : null;
      if (decision.action === "attach" && chosen && row) {
        const saved = await attachListedPayment({
          row,
          payment: chosen,
          next: decision.next,
          playerId: player.id,
        });
        items.push({
          playerId: player.id,
          name: player.name,
          outcome: "skipped",
          message:
            saved.state === "paid"
              ? "Este mês já está pago."
              : saved.state === "waived"
                ? "Este mês está isento."
                : "Já existe cobrança deste mês.",
        });
        await refreshAccount(player.id);
        continue;
      }

      if (player.name.trim().length < 2) {
        items.push({ playerId: player.id, name: player.name, outcome: "skipped", message: "Falta o nome." });
        continue;
      }
      const phone = nationalMobileDigits(player.phone);
      if (!phone) {
        items.push({
          playerId: player.id,
          name: player.name,
          outcome: "skipped",
          message: "Falta o celular.",
        });
        continue;
      }
      if (!billing) {
        billing = await prisma.playerBilling.create({
          data: { playerId: player.id, mobilePhone: phone },
        });
      }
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

      const slot = row ?? (await ensurePendingRow({
        billingId: billing.id,
        month,
        valueCents: settings.monthlyAmountCents,
        dueDate,
      }));
      if (decision.action === "attach" && chosen) {
        const saved = await attachListedPayment({
          row: slot,
          payment: chosen,
          next: decision.next,
          playerId: player.id,
        });
        items.push({
          playerId: player.id,
          name: player.name,
          outcome: "skipped",
          message: saved.state === "paid" ? "Este mês já está pago." : "Já existe cobrança deste mês.",
        });
        await refreshAccount(player.id);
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
      const wantsCard = Boolean(billing.autoChargeCard && billing.creditCardToken);
      let payment: AsaasPayment | null = null;
      let usedCard = false;
      let cardFellBack = false;
      if (wantsCard && billing.creditCardToken) {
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
          cardFellBack = true;
        }
      }
      if (!payment) {
        const again = await listMonthPayments(ensured.client, player.id, month);
        const recovered = decideMonthGeneration({
          local: monthStateFromRow(slot),
          remote: again.map((item) => ({ id: item.id, status: item.status, deleted: item.deleted })),
        });
        await rememberOrphans(again, recovered.orphans, player.id, month);
        if (recovered.action === "attach" || recovered.action === "skip") {
          const found = again.find((item) => recovered.action === "attach" && item.id === recovered.paymentId);
          if (found) {
            const saved = await attachListedPayment({
              row: await findMonthRow(billing.id, month) ?? slot,
              payment: found,
              next: recovered.action === "attach" ? recovered.next : "paid",
              playerId: player.id,
            });
            items.push({
              playerId: player.id,
              name: player.name,
              outcome: "skipped",
              message: saved.state === "paid" ? "Este mês já está pago." : "Já existe cobrança deste mês.",
            });
            await refreshAccount(player.id);
            continue;
          }
          if (recovered.action === "skip") {
            items.push({
              playerId: player.id,
              name: player.name,
              outcome: "skipped",
              message: recovered.reason === "waived" ? "Este mês está isento." : "Este mês já está pago.",
            });
            continue;
          }
        }
        payment = await ensured.client.createPayment({ ...base, billingType: "PIX" });
      }

      const afterCreate = await listMonthPayments(ensured.client, player.id, month);
      const finalDecision = decideMonthGeneration({
        local: monthStateFromRow(slot),
        remote: afterCreate.map((item) => ({ id: item.id, status: item.status, deleted: item.deleted })),
      });
      await rememberOrphans(afterCreate, finalDecision.orphans, player.id, month);
      const finalPayment =
        (finalDecision.action === "attach"
          ? afterCreate.find((item) => item.id === finalDecision.paymentId)
          : null) ?? payment;
      const latest = (await findMonthRow(billing.id, month)) ?? slot;
      const saved = await attachListedPayment({
        row: latest,
        payment: finalPayment,
        next:
          finalDecision.action === "attach"
            ? finalDecision.next
            : asaasPaymentIsPaid(finalPayment.status, finalPayment.deleted)
              ? "paid"
              : "pending",
        playerId: player.id,
      });
      if (finalPayment.id !== saved.row.asaasPaymentId) {
        if (asaasPaymentIsPaid(finalPayment.status, finalPayment.deleted)) {
          const latestRow = (await findMonthRow(billing.id, month)) ?? saved.row;
          if (monthStateFromRow(latestRow) !== "paid") {
            await writeMonthTransition({
              row: latestRow,
              event: "payment_paid",
              payment: finalPayment,
              playerId: player.id,
            });
          }
        }
        if ((await findMonthRow(billing.id, month))?.asaasPaymentId !== finalPayment.id) {
          await recordOrphanPayment({
            asaasPaymentId: finalPayment.id,
            playerId: player.id,
            referenceMonth: month,
            status: finalPayment.status ?? null,
          });
        }
      }
      await refreshAccount(player.id);
      const attached = saved.row.asaasPaymentId === finalPayment.id;
      const createdThisCall = attached && finalPayment.id === payment.id;
      items.push({
        playerId: player.id,
        name: player.name,
        outcome: createdThisCall ? "created" : "skipped",
        message:
          saved.state === "waived"
            ? "Este mês está isento."
            : !createdThisCall && saved.state === "paid"
              ? "Este mês já está pago."
              : usedCard
                ? "Cobrança no cartão salvo."
                : cardFellBack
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
  const reason =
    input.reason?.trim() || "Isenção da mensalidade (por exemplo, campeão da Comunidade).";
  let row = await findMonthRow(billing.id, input.month);
  const local = row ? monthStateFromRow(row) : "pending";
  const config = readAsaasConfig();
  const client = config ? createAsaasClient(config) : null;
  const listed = client ? await listMonthPayments(client, player.id, input.month) : [];
  let remote: "none" | "missing" | "open" | "paid" = "none";
  let payment =
    listed.find((item) => item.id && asaasPaymentIsPaid(item.status, item.deleted)) ??
    listed.find((item) => item.id && !item.deleted) ??
    null;
  if (payment && asaasPaymentIsPaid(payment.status, payment.deleted)) remote = "paid";
  else if (payment) remote = "open";
  else if (row && isAsaasPaymentId(row.asaasPaymentId)) {
    if (!client) {
      throw new BillingError(
        409,
        "Esta cobrança ainda está no Asaas e a integração está desligada. Não dá para isentar sem cancelar a fatura.",
      );
    }
    remote = await remotePicture(client, row.asaasPaymentId);
  }

  const decision = decideWaiver({ local: row ? local : "pending", remote });
  if (decision.action === "refuse_paid") {
    if (payment?.id && payment.id !== row?.asaasPaymentId) {
      await recordOrphanPayment({
        asaasPaymentId: payment.id,
        playerId: player.id,
        referenceMonth: input.month,
        status: payment.status ?? null,
      });
    }
    return paidWaiverReply(row?.id ?? null);
  }

  const extras = listed
    .map((item) => item.id)
    .filter((id): id is string => Boolean(id && id !== payment?.id));
  await rememberOrphans(listed, extras, player.id, input.month);

  if (decision.action === "cancel_then_waive") {
    const paymentId = payment?.id ?? row?.asaasPaymentId;
    if (!paymentId || !isAsaasPaymentId(paymentId)) {
      remote = "missing";
    } else {
      if (!client) {
        throw new BillingError(
          409,
          "Esta cobrança ainda está no Asaas e a integração está desligada. Não dá para isentar sem cancelar a fatura.",
        );
      }
      const canceled = await cancelOpenPayment(client, paymentId);
      if (canceled === "paid") {
        payment = await client.getPayment(paymentId);
        remote = "paid";
      }
    }
  }

  if (remote === "paid" || decision.action === "become_paid") {
    const paidPayment = payment;
    if (!row) {
      const dueDay = String(Math.min(28, Math.max(1, settings.dueDay))).padStart(2, "0");
      row = await ensurePendingRow({
        billingId: billing.id,
        month: input.month,
        valueCents: settings.monthlyAmountCents,
        dueDate: `${input.month}-${dueDay}`,
      });
    }
    if (paidPayment) {
      await writeMonthTransition({
        row,
        event: "payment_paid",
        payment: paidPayment,
        playerId: player.id,
      });
    } else if (monthStateFromRow(row) !== "paid") {
      await writeMonthTransition({ row, event: "payment_paid", playerId: player.id });
    }
    await refreshAccount(player.id);
    return {
      ok: true as const,
      already: false,
      state: "paid" as const,
      chargeId: row.id,
      warning: PAID_REMOTE_WARNING,
    };
  }

  if (decision.action === "already" && remote !== "open") {
    return {
      ok: true as const,
      already: true,
      state: "waived" as const,
      chargeId: row?.id ?? null,
      warning: null,
    };
  }

  const dueDay = String(Math.min(28, Math.max(1, settings.dueDay))).padStart(2, "0");
  if (!row) {
    try {
      row = await prisma.billingCharge.create({
        data: {
          playerBillingId: billing.id,
          asaasPaymentId: `waive_${randomUUID()}`,
          kind: "subscription",
          referenceMonth: input.month,
          valueCents: settings.monthlyAmountCents,
          status: "pending",
          monthState: "waived",
          version: 0,
          billingType: "PIX",
          dueDate: new Date(`${input.month}-${dueDay}T00:00:00.000Z`),
          waivedAt: new Date(),
          waiverReason: reason,
          settlementSource: "manual",
        },
      });
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      row = await findMonthRow(billing.id, input.month);
      if (!row) throw error;
    }
  }
  if (monthStateFromRow(row) !== "waived") {
    const saved = await writeMonthTransition({
      row,
      event: "waive_confirmed",
      waiverReason: reason,
      playerId: player.id,
    });
    row = saved.row;
    if (saved.state === "paid") {
      await refreshAccount(player.id);
      return {
        ok: true as const,
        already: false,
        state: "paid" as const,
        chargeId: row.id,
        warning: PAID_REMOTE_WARNING,
      };
    }
  }
  await refreshAccount(player.id);
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "update",
    entityType: "billing_charge",
    entityId: player.id,
    description: `Isentou a mensalidade de ${input.month}`,
    details: { playerId: player.id, month: input.month, reason },
  });
  return {
    ok: true as const,
    already: false,
    state: "waived" as const,
    chargeId: row.id,
    warning: null,
  };
}
