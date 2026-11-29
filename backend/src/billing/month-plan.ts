export type MonthChargeExisting = "none" | "open" | "paid" | "waived" | "canceled";

/** Isenção vale mesmo se o webhook já marcou a fatura como cancelada. */
export function monthSlotOf(
  charges: Array<{ status: string; waivedAt: Date | null }>,
): MonthChargeExisting {
  if (charges.some((charge) => charge.waivedAt)) return "waived";
  const live = charges.filter(
    (charge) => charge.status !== "canceled" && charge.status !== "refunded",
  );
  if (
    live.some(
      (charge) => charge.status === "received" || charge.status === "confirmed",
    )
  ) {
    return "paid";
  }
  if (live.some((charge) => charge.status === "pending" || charge.status === "overdue")) {
    return "open";
  }
  return "none";
}

export { isAsaasPaymentId as isCollectibleAsaasPayment, monthPaymentReference } from "./month-state.js";

/** Id local antigo, de antes da linha única do mês. Não é fatura do Asaas. */
export function monthReserveId(playerBillingId: string, month: string): string {
  return `reserve:${playerBillingId}:${month}`;
}

export function pickReusablePayment<
  T extends { id?: string; deleted?: boolean | null; status?: string | null },
>(payments: T[]): T | null {
  for (const payment of payments) {
    if (!payment.id || payment.deleted) continue;
    const status = (payment.status ?? "").toUpperCase();
    if (status.includes("REFUND") || status.includes("CHARGEBACK")) continue;
    return payment;
  }
  return null;
}

export type MonthChargePlan =
  | { action: "skip"; reason: string }
  | { action: "create"; method: "PIX" | "CREDIT_CARD" };

/**
 * Decide a cobrança do mês sem falar com o Asaas.
 * Cartão automático só quando o jogador pediu e já existe token.
 * Nos outros casos a cobrança nasce em Pix; o portal ainda pode cobrar o cartão salvo.
 */
export function planMonthCharge(input: {
  hasName: boolean;
  hasPhone: boolean;
  autoChargeCard: boolean;
  hasToken: boolean;
  existing: MonthChargeExisting;
}): MonthChargePlan {
  if (!input.hasName) return { action: "skip", reason: "Falta o nome." };
  if (!input.hasPhone) return { action: "skip", reason: "Falta o celular." };
  if (input.existing === "paid") return { action: "skip", reason: "Este mês já está pago." };
  if (input.existing === "waived") return { action: "skip", reason: "Este mês está isento." };
  if (input.existing === "open") return { action: "skip", reason: "Já existe cobrança deste mês." };
  if (input.autoChargeCard && input.hasToken) {
    return { action: "create", method: "CREDIT_CARD" };
  }
  return { action: "create", method: "PIX" };
}
