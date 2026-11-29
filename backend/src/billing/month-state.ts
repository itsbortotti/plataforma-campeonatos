/**
 * Mensalidade: uma linha por jogador e mês.
 *
 * Estados: pending → paid | waived | canceled.
 *
 * Transições:
 * - payment_paid: qualquer estado → paid. Pago é terminal e vence tudo.
 *   O mesmo evento em paid não muda nada (idempotente). Nunca é descartado.
 * - waive_confirmed: pending ou canceled → waived. waived fica waived.
 *   paid recusa (estorno é manual).
 * - waive_seen_paid: o Asaas disse que a fatura foi paga ao isentar → paid.
 * - payment_deleted: pending → canceled. waived continua waived.
 *   paid não muda (não cancelamos nem apagamos cobrança que chegou paga).
 * - payment_open: pending continua pending. paid, waived e canceled não reabrem.
 * - reopen: canceled → pending, só ao gerar de novo quando não há fatura viva.
 *   paid recusa. waived recusa: isenção não libera a vaga do mês.
 */

export const MONTH_STATES = ["pending", "paid", "waived", "canceled"] as const;
export type MonthState = (typeof MONTH_STATES)[number];

export type MonthEvent =
  | "payment_paid"
  | "waive_confirmed"
  | "waive_seen_paid"
  | "payment_deleted"
  | "payment_open"
  | "reopen";

export type MonthTransition =
  | { ok: true; state: MonthState; changed: boolean }
  | { ok: false; state: MonthState; reason: "paid_terminal" | "waived_holds_slot" };

const PAID_REFUSAL =
  "Esta mensalidade já está paga. Isentar ou cancelar agora exige estorno manual no Asaas.";

export function paidRefusalMessage(): string {
  return PAID_REFUSAL;
}

/** Mês já pago: a isenção não muda a linha. Quem chamou segue e mostra o estorno. */
export function paidWaiverReply(chargeId: string | null): {
  ok: true;
  already: true;
  state: "paid";
  chargeId: string | null;
  warning: string;
} {
  return {
    ok: true,
    already: true,
    state: "paid",
    chargeId,
    warning: PAID_REFUSAL,
  };
}

/** Só a isenção de fato altera o mês. Pago registra o prêmio e não isenta. */
export function waiverChangesMonth(state: "paid" | "waived"): boolean {
  return state === "waived";
}

export function applyMonthEvent(state: MonthState, event: MonthEvent): MonthTransition {
  if (event === "payment_paid" || event === "waive_seen_paid") {
    return { ok: true, state: "paid", changed: state !== "paid" };
  }
  if (event === "reopen") {
    if (state === "paid") return { ok: false, state, reason: "paid_terminal" };
    if (state === "waived") return { ok: false, state, reason: "waived_holds_slot" };
    return { ok: true, state: "pending", changed: state !== "pending" };
  }
  if (state === "paid") {
    return { ok: false, state, reason: "paid_terminal" };
  }
  if (event === "waive_confirmed") {
    return { ok: true, state: "waived", changed: state !== "waived" };
  }
  if (event === "payment_deleted") {
    if (state === "waived") return { ok: true, state: "waived", changed: false };
    if (state === "canceled") return { ok: true, state: "canceled", changed: false };
    return { ok: true, state: "canceled", changed: true };
  }
  return { ok: true, state, changed: false };
}

/** externalReference estável. Consultar antes de criar. */
export function monthPaymentReference(playerId: string, month: string): string {
  return `${playerId}:${month}`;
}

export function parseMonthPaymentReference(
  value: string | null | undefined,
): { playerId: string; month: string } | null {
  if (!value) return null;
  const match = /^(?:sub:)?([0-9a-f-]{36}):(\d{4}-(?:0[1-9]|1[0-2]))$/i.exec(value);
  if (!match?.[1] || !match[2]) return null;
  return { playerId: match[1], month: match[2] };
}

const LOCAL_PAYMENT_PREFIXES = ["manual_", "waive_", "reserve:", "local:", "moved:"];

/** Id que existe no Asaas. Reserva, baixa local e isenção sem fatura não. */
export function isAsaasPaymentId(paymentId: string): boolean {
  return !LOCAL_PAYMENT_PREFIXES.some((prefix) => paymentId.startsWith(prefix));
}

export function monthStateFromRow(row: {
  monthState?: string | null;
  status: string;
  waivedAt?: Date | null;
}): MonthState {
  if (
    row.monthState === "pending" ||
    row.monthState === "paid" ||
    row.monthState === "waived" ||
    row.monthState === "canceled"
  ) {
    return row.monthState;
  }
  if (row.status === "received" || row.status === "confirmed") return "paid";
  if (row.waivedAt) return "waived";
  if (row.status === "canceled" || row.status === "refunded") return "canceled";
  return "pending";
}

export function asaasPaymentIsPaid(status: string | null | undefined, deleted?: boolean | null): boolean {
  if (deleted) return false;
  const normalized = (status ?? "").toUpperCase();
  return (
    normalized === "RECEIVED" ||
    normalized === "CONFIRMED" ||
    normalized === "RECEIVED_IN_CASH" ||
    normalized === "DUNNING_RECEIVED"
  );
}

export type RemotePayment = { id: string; status?: string | null; deleted?: boolean | null };

export type GenerateDecision =
  | { action: "skip"; reason: "paid" | "waived" | "canceled"; orphans: string[] }
  | { action: "attach"; paymentId: string; next: MonthState; orphans: string[] }
  | { action: "create"; orphans: string[] };

/**
 * Não cancela nem apaga fatura no Asaas. O que sobrar vira órfã para o admin.
 * Pago remoto vence o estado local.
 */
export function decideMonthGeneration(input: {
  local: MonthState | null;
  remote: RemotePayment[];
}): GenerateDecision {
  const live = input.remote.filter((payment) => payment.id && !payment.deleted);
  const paid = live.find((payment) => asaasPaymentIsPaid(payment.status, payment.deleted));
  const chosen = paid ?? live[0] ?? null;
  const orphans = live.filter((payment) => payment.id !== chosen?.id).map((payment) => payment.id);
  if (chosen && asaasPaymentIsPaid(chosen.status, chosen.deleted)) {
    return { action: "attach", paymentId: chosen.id, next: "paid", orphans };
  }
  if (input.local === "paid") return { action: "skip", reason: "paid", orphans };
  if (input.local === "waived") return { action: "skip", reason: "waived", orphans };
  if (chosen) return { action: "attach", paymentId: chosen.id, next: "pending", orphans };
  return { action: "create", orphans };
}

export type WaiveDecision =
  | { action: "refuse_paid" }
  | { action: "already" }
  | { action: "become_paid" }
  | { action: "cancel_then_waive" }
  | { action: "mark_waived" };

/**
 * Isentar só depois de o Asaas confirmar o cancelamento, ou se a fatura não existe.
 * Mês já isento com fatura ainda aberta pede o cancelamento de novo.
 * Se o Asaas disser que foi paga, o mês vira pago.
 */
export function decideWaiver(input: {
  local: MonthState;
  remote: "none" | "missing" | "open" | "paid";
}): WaiveDecision {
  if (input.remote === "paid") return { action: "become_paid" };
  if (input.local === "paid") return { action: "refuse_paid" };
  if (input.remote === "open") return { action: "cancel_then_waive" };
  if (input.local === "waived") return { action: "already" };
  return { action: "mark_waived" };
}

export type IncomingStatus = "paid" | "open" | "deleted";

export type IncomingDecision =
  | { action: "create"; state: MonthState }
  | { action: "update"; state: MonthState; orphanPaymentId: string | null }
  | { action: "keep"; state: MonthState; orphanPaymentId: string | null };

/**
 * Webhook na linha do mês. Pago entra sempre.
 * Outro id que não cabe na linha vira órfã e não é cancelado.
 */
export function reconcileIncomingPayment(input: {
  local: MonthState | null;
  localPaymentId: string | null;
  incomingPaymentId: string;
  incomingStatus: IncomingStatus;
}): IncomingDecision {
  const event: MonthEvent =
    input.incomingStatus === "paid"
      ? "payment_paid"
      : input.incomingStatus === "deleted"
        ? "payment_deleted"
        : "payment_open";

  if (!input.local) {
    const created = applyMonthEvent("pending", event);
    return { action: "create", state: created.ok ? created.state : "pending" };
  }

  const next = applyMonthEvent(input.local, event);
  const previousIsOtherAsaas =
    Boolean(input.localPaymentId) &&
    input.localPaymentId !== input.incomingPaymentId &&
    isAsaasPaymentId(input.localPaymentId ?? "");

  if (!next.ok) {
    return {
      action: "keep",
      state: input.local,
      orphanPaymentId:
        input.localPaymentId !== input.incomingPaymentId ? input.incomingPaymentId : null,
    };
  }

  if (event === "payment_paid") {
    return {
      action: "update",
      state: "paid",
      orphanPaymentId: previousIsOtherAsaas ? input.localPaymentId : null,
    };
  }

  if (
    input.localPaymentId &&
    input.localPaymentId !== input.incomingPaymentId &&
    isAsaasPaymentId(input.localPaymentId)
  ) {
    return {
      action: "keep",
      state: input.local,
      orphanPaymentId: input.incomingPaymentId,
    };
  }

  return { action: "update", state: next.state, orphanPaymentId: null };
}

/** Cobrança que não cabe na linha do mês. Nunca é cancelada automaticamente. */
export function orphanDisposition(): "reconcile" {
  return "reconcile";
}

export function optimisticWriteMatched(count: number): "applied" | "conflict" {
  return count === 1 ? "applied" : "conflict";
}
