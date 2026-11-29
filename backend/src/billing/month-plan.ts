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

const LOCAL_PAYMENT_PREFIXES = ["manual_", "waive_", "reserve:"];

/** Cobrança que ainda pode ser paga no Asaas. Reservas e baixas locais não. */
export function isCollectibleAsaasPayment(paymentId: string): boolean {
  return !LOCAL_PAYMENT_PREFIXES.some((prefix) => paymentId.startsWith(prefix));
}

/** Uma reserva por jogador e mês. O id único impede a segunda cobrança. */
export function monthReserveId(playerBillingId: string, month: string): string {
  return `reserve:${playerBillingId}:${month}`;
}

/** Mesma referência em toda tentativa, para achar a fatura se a resposta se perder. */
export function monthPaymentReference(playerId: string, month: string): string {
  return `sub:${playerId}:${month}`;
}

/**
 * Fatura que não ficou gravada na linha. A reaproveitada também sai se o mês foi isento.
 * Não apaga uma fatura que outra cobrança já usa.
 */
export function shouldCancelOrphanPayment(input: {
  createdHere: boolean;
  waived: boolean;
  ownedElsewhere: boolean;
}): boolean {
  if (input.ownedElsewhere) return false;
  return input.createdHere || input.waived;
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
