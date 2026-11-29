import { describe, expect, it } from "vitest";
import { savedCardFromTokenizeResponse } from "../billing/card.js";
import {
  buildCustomerPayload,
  isStorePaymentReference,
  storePaymentReference,
} from "../billing/domain.js";
import {
  isCollectibleAsaasPayment,
  monthPaymentReference,
  monthReserveId,
  monthSlotOf,
  pickReusablePayment,
  planMonthCharge,
  shouldCancelOrphanPayment,
} from "../billing/month-plan.js";
import { playerLoginRateLimitKey } from "../services/login-rate-limit.js";
import {
  hashLoginCode,
  loginCodeMatches,
  playerAccessUrl,
  readOtpWebhookUrl,
} from "./codes.js";

describe("cobrança do mês", () => {
  it("gera Pix quando falta cartão e pula quem já pagou ou está sem celular", () => {
    expect(
      planMonthCharge({
        hasName: true,
        hasPhone: true,
        autoChargeCard: false,
        hasToken: false,
        existing: "none",
      }),
    ).toEqual({ action: "create", method: "PIX" });
    expect(
      planMonthCharge({
        hasName: true,
        hasPhone: true,
        autoChargeCard: true,
        hasToken: true,
        existing: "canceled",
      }),
    ).toEqual({ action: "create", method: "CREDIT_CARD" });
    expect(
      planMonthCharge({
        hasName: true,
        hasPhone: false,
        autoChargeCard: false,
        hasToken: false,
        existing: "none",
      }).action,
    ).toBe("skip");
    expect(
      planMonthCharge({
        hasName: true,
        hasPhone: true,
        autoChargeCard: true,
        hasToken: true,
        existing: "paid",
      }).action,
    ).toBe("skip");
    expect(
      planMonthCharge({
        hasName: true,
        hasPhone: true,
        autoChargeCard: false,
        hasToken: false,
        existing: "waived",
      }).action,
    ).toBe("skip");
  });

  it("não trata reserva, baixa manual ou isenção como fatura do Asaas", () => {
    expect(isCollectibleAsaasPayment("pay_123")).toBe(true);
    expect(isCollectibleAsaasPayment("manual_abc")).toBe(false);
    expect(isCollectibleAsaasPayment("waive_abc")).toBe(false);
    expect(isCollectibleAsaasPayment(monthReserveId("bill", "2026-11"))).toBe(false);
    expect(monthPaymentReference("player-1", "2026-11")).toBe("sub:player-1:2026-11");
    expect(
      pickReusablePayment([
        { id: "pay_old", deleted: true, status: "PENDING" },
        { id: "pay_refund", deleted: false, status: "REFUNDED" },
        { id: "pay_live", deleted: false, status: "PENDING" },
      ])?.id,
    ).toBe("pay_live");
  });

  it("mantém o mês isento depois que a fatura cancelada chega do webhook", () => {
    expect(
      monthSlotOf([{ status: "canceled", waivedAt: new Date("2026-11-01") }]),
    ).toBe("waived");
    expect(monthSlotOf([{ status: "canceled", waivedAt: null }])).toBe("none");
  });

  it("cancela a fatura reaproveitada se a isenção ganhou a vaga", () => {
    expect(
      shouldCancelOrphanPayment({ createdHere: false, waived: true, ownedElsewhere: false }),
    ).toBe(true);
    expect(
      shouldCancelOrphanPayment({ createdHere: false, waived: false, ownedElsewhere: false }),
    ).toBe(false);
    expect(
      shouldCancelOrphanPayment({ createdHere: true, waived: false, ownedElsewhere: true }),
    ).toBe(false);
  });
});

describe("cartão tokenizado", () => {
  it("guarda só token, bandeira e os 4 últimos", () => {
    const pan = "4111111111111234";
    const saved = savedCardFromTokenizeResponse({
      creditCardToken: "tok_teste_123456",
      creditCardBrand: "VISA",
      creditCardNumber: pan,
    });
    expect(saved).toEqual({ token: "tok_teste_123456", last4: "1234", brand: "VISA" });
    expect(JSON.stringify(saved)).not.toContain(pan);
    expect(savedCardFromTokenizeResponse({ creditCardNumber: "1234" })).toBeNull();
  });
});

describe("cliente Asaas", () => {
  it("não manda CPF vazio e separa cobrança da loja da mensalidade", () => {
    const payload = buildCustomerPayload({
      name: "Ana",
      mobilePhone: "+5511988887777",
      playerId: "11111111-1111-4111-8111-111111111111",
    });
    expect(payload).not.toHaveProperty("cpfCnpj");
    expect(payload.mobilePhone).toBe("11988887777");
    const orderId = "22222222-2222-4222-8222-222222222222";
    expect(isStorePaymentReference(storePaymentReference(orderId))).toBe(true);
    expect(isStorePaymentReference(orderId)).toBe(false);
  });
});

describe("login do jogador", () => {
  it("confere o código sem guardar o texto e deixa o provedor desligado por padrão", () => {
    const hash = hashLoginCode("segredo", "+5511988887777", "123456");
    expect(hash).not.toContain("123456");
    expect(loginCodeMatches("segredo", "+5511988887777", "123456", hash)).toBe(true);
    expect(loginCodeMatches("segredo", "+5511988887777", "000000", hash)).toBe(false);
    expect(readOtpWebhookUrl({})).toBeNull();
    expect(playerAccessUrl("http://127.0.0.1:3000", "abc")).toBe(
      "http://127.0.0.1:3000/jogador?token=abc",
    );
    expect(playerLoginRateLimitKey("10.0.0.8", "(11) 98888-7777")).toBe(
      "player\n10.0.0.8\n11988887777",
    );
  });
});
