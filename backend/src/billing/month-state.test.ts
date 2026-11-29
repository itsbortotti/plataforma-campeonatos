import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applyMonthEvent,
  decideMonthGeneration,
  decideWaiver,
  monthPaymentReference,
  optimisticWriteMatched,
  orphanDisposition,
  paidRefusalMessage,
  paidWaiverReply,
  parseMonthPaymentReference,
  reconcileIncomingPayment,
  waiverChangesMonth,
} from "./month-state.js";

const playerId = "11111111-1111-4111-8111-111111111111";

describe("máquina da mensalidade", () => {
  it("pago é terminal e recusa isenção", () => {
    expect(applyMonthEvent("paid", "waive_confirmed")).toEqual({
      ok: false,
      state: "paid",
      reason: "paid_terminal",
    });
    expect(applyMonthEvent("paid", "payment_deleted").state).toBe("paid");
    expect(paidRefusalMessage()).toMatch(/estorno manual/i);
  });

  it("webhook pago nunca é descartado, mesmo isento ou cancelado", () => {
    expect(applyMonthEvent("waived", "payment_paid")).toEqual({
      ok: true,
      state: "paid",
      changed: true,
    });
    expect(applyMonthEvent("canceled", "payment_paid").state).toBe("paid");
    expect(applyMonthEvent("pending", "payment_paid").state).toBe("paid");
    expect(applyMonthEvent("paid", "payment_paid")).toEqual({
      ok: true,
      state: "paid",
      changed: false,
    });
  });

  it("isentar confirmado não reabre e cancelar a fatura não tira a isenção", () => {
    expect(applyMonthEvent("pending", "waive_confirmed").state).toBe("waived");
    expect(applyMonthEvent("waived", "payment_deleted")).toEqual({
      ok: true,
      state: "waived",
      changed: false,
    });
    const opened = applyMonthEvent("waived", "payment_open");
    expect(opened.ok && opened.changed).toBe(false);
  });
});

describe("races que o Bugbot apontou", () => {
  it("gerar duas vezes não abre outra cobrança: a segunda só anexa ou pula", () => {
    const remote = [{ id: "pay_1", status: "PENDING" }];
    expect(decideMonthGeneration({ local: null, remote })).toEqual({
      action: "attach",
      paymentId: "pay_1",
      next: "pending",
      orphans: [],
    });
    expect(decideMonthGeneration({ local: "pending", remote })).toEqual({
      action: "attach",
      paymentId: "pay_1",
      next: "pending",
      orphans: [],
    });
    expect(monthPaymentReference(playerId, "2026-11")).toBe(`${playerId}:2026-11`);
  });

  it("isentar com fatura aberta pede cancelamento antes de marcar isento", () => {
    expect(decideWaiver({ local: "pending", remote: "open" })).toEqual({
      action: "cancel_then_waive",
    });
    expect(decideWaiver({ local: "waived", remote: "open" })).toEqual({
      action: "cancel_then_waive",
    });
    expect(decideWaiver({ local: "pending", remote: "missing" })).toEqual({
      action: "mark_waived",
    });
  });

  it("isentar não libera a vaga: mês isento não cria outra cobrança", () => {
    expect(decideMonthGeneration({ local: "waived", remote: [] })).toEqual({
      action: "skip",
      reason: "waived",
      orphans: [],
    });
    expect(decideWaiver({ local: "waived", remote: "none" })).toEqual({ action: "already" });
  });

  it("webhook pago em mês isento vira pago e não é engolido", () => {
    expect(applyMonthEvent("waived", "payment_paid").ok).toBe(true);
    expect(decideMonthGeneration({
      local: "waived",
      remote: [{ id: "pay_paid", status: "RECEIVED" }],
    })).toEqual({
      action: "attach",
      paymentId: "pay_paid",
      next: "paid",
      orphans: [],
    });
  });

  it("adoção de pagamento não cancela a fatura: órfã só vai para reconciliação", () => {
    const decision = decideMonthGeneration({
      local: "pending",
      remote: [
        { id: "pay_paid", status: "RECEIVED" },
        { id: "pay_extra", status: "PENDING" },
      ],
    });
    expect(decision).toEqual({
      action: "attach",
      paymentId: "pay_paid",
      next: "paid",
      orphans: ["pay_extra"],
    });
    expect(orphanDisposition()).toBe("reconcile");
    expect(JSON.stringify(decision)).not.toMatch(/delete|cancel/);
    expect(
      reconcileIncomingPayment({
        local: "waived",
        localPaymentId: "reserve:bill:2026-11",
        incomingPaymentId: "pay_paid",
        incomingStatus: "paid",
      }),
    ).toEqual({ action: "update", state: "paid", orphanPaymentId: null });
    expect(
      reconcileIncomingPayment({
        local: "paid",
        localPaymentId: "pay_paid",
        incomingPaymentId: "pay_paid",
        incomingStatus: "deleted",
      }),
    ).toEqual({ action: "keep", state: "paid", orphanPaymentId: null });
    expect(
      reconcileIncomingPayment({
        local: "pending",
        localPaymentId: "pay_live",
        incomingPaymentId: "pay_extra",
        incomingStatus: "open",
      }),
    ).toEqual({ action: "keep", state: "pending", orphanPaymentId: "pay_extra" });
  });

  it("mês já pago não impede o fechamento da Comunidade", () => {
    expect(decideWaiver({ local: "paid", remote: "none" })).toEqual({ action: "refuse_paid" });
    expect(decideWaiver({ local: "paid", remote: "missing" })).toEqual({ action: "refuse_paid" });
    const reply = paidWaiverReply("charge-1");
    expect(reply.state).toBe("paid");
    expect(reply.warning).toMatch(/estorno manual/i);
    expect(waiverChangesMonth(reply.state)).toBe(false);
    expect(waiverChangesMonth("waived")).toBe(true);
  });

  it("Asaas diz pago no meio da isenção e o mês vira pago", () => {
    expect(decideWaiver({ local: "pending", remote: "paid" })).toEqual({
      action: "become_paid",
    });
    expect(decideWaiver({ local: "paid", remote: "open" })).toEqual({
      action: "refuse_paid",
    });
  });

  it("lock otimista: a segunda escrita simultânea não aplica", () => {
    expect(optimisticWriteMatched(1)).toBe("applied");
    expect(optimisticWriteMatched(0)).toBe("conflict");
  });

  it("lê a referência playerId:YYYY-MM", () => {
    expect(parseMonthPaymentReference(`${playerId}:2026-11`)).toEqual({
      playerId,
      month: "2026-11",
    });
    expect(parseMonthPaymentReference(`sub:${playerId}:2026-11`)).toEqual({
      playerId,
      month: "2026-11",
    });
    expect(parseMonthPaymentReference("sub:old")).toBeNull();
  });

  it("o código não cancela órfã nem reserva vaga", () => {
    const batch = readFileSync(new URL("./month-batch.ts", import.meta.url), "utf8");
    const repo = readFileSync(new URL("./prisma-repo.ts", import.meta.url), "utf8");
    expect(batch).not.toMatch(/keepReservedPayment|shouldCancelOrphanPayment|claimMonthSlot/);
    expect(repo).not.toMatch(/adoptingPaidWaiver|waivedSibling/);
    expect(batch.match(/deletePayment/g)?.length ?? 0).toBe(1);
  });
});
