export type MonthChargeExisting = "none" | "open" | "paid" | "waived" | "canceled";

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
