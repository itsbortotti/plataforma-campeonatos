import { describe, expect, it } from "vitest";
import {
  createHitLimiter,
  interestRateLimitKey,
  interestsToCsv,
  missingStoreProducts,
  parseExternalUrl,
  parsePriceFrom,
  parseProductPatch,
  storeProductSeeds,
  validateInterest,
  StoreError,
} from "./store-catalog.js";

const TEAM = "11111111-1111-4111-8111-111111111111";

describe("catálogo padrão da loja", () => {
  it("cria camisa, agasalho, boné e garrafa sem preço e sem link", () => {
    const seeds = storeProductSeeds({ teamId: TEAM, teamName: "Tormento" });
    expect(seeds.map((seed) => seed.kind)).toEqual([
      "jersey",
      "jacket",
      "cap",
      "bottle",
    ]);
    expect(seeds.every((seed) => !("priceFrom" in seed))).toBe(true);
    expect(seeds.every((seed) => !("externalUrl" in seed))).toBe(true);
    expect(seeds[0]?.description).toBe(
      "Camisa de jogo do time Tormento, com nome e número personalizados.",
    );
    expect(seeds[0]?.teamKey).toBe(TEAM);
  });

  it("não repete o que já existe e inclui a liga", () => {
    const missing = missingStoreProducts(
      [{ id: TEAM, name: "Tormento" }],
      [{ teamKey: "", kind: "jersey" }],
    );
    const keys = missing.map((seed) => `${seed.teamKey}:${seed.kind}`);
    expect(keys).not.toContain(":jersey");
    expect(keys).toContain(":jacket");
    expect(keys).toContain(`${TEAM}:jersey`);
    expect(missing.find((seed) => seed.teamKey === "")?.description).toContain(
      "Liga S.F.L",
    );
  });
});

describe("preço e link", () => {
  it("deixa o preço vazio e não inventa valor", () => {
    expect(parsePriceFrom(null)).toBeNull();
    expect(parsePriceFrom("")).toBeNull();
    expect(parsePriceFrom("  ")).toBeNull();
    expect(parsePriceFrom("89,9")).toBe("89.90");
    expect(parsePriceFrom("R$ 10,50")).toBe("10.50");
  });

  it("recusa preço e link inválidos", () => {
    expect(() => parsePriceFrom("-1")).toThrow(StoreError);
    expect(() => parsePriceFrom("oitenta")).toThrow(StoreError);
    expect(parseExternalUrl("")).toBeNull();
    expect(parseExternalUrl("https://www.bywev.com/sfl")).toBe(
      "https://www.bywev.com/sfl",
    );
    expect(() => parseExternalUrl("javascript:alert(1)")).toThrow(StoreError);
    expect(() => parseExternalUrl("www.bywev.com")).toThrow(StoreError);
  });

  it("exige os campos editáveis do admin", () => {
    const patch = parseProductPatch({
      name: "Camisa de jogo",
      description: "Camisa oficial.",
      priceFrom: "",
      externalUrl: "https://www.bywev.com/time",
      active: false,
      sortOrder: 2,
    });
    expect(patch.priceFrom).toBeNull();
    expect(patch.externalUrl).toBe("https://www.bywev.com/time");
    expect(patch.active).toBe(false);
    expect(patch.sortOrder).toBe(2);
  });
});

describe("interesse", () => {
  const base = {
    buyerName: "Ana Souza",
    phone: "(11) 98888-7777",
    size: "M",
    customName: "ANA",
    customNumber: "10",
    teamId: TEAM,
    productTeamId: TEAM,
    teamIds: [TEAM],
    productActive: true,
    productHasLink: false,
    kind: "jersey" as const,
  };

  it("guarda nome, telefone, tamanho, nome e número da camisa", () => {
    const draft = validateInterest(base);
    expect(draft).toMatchObject({
      buyerName: "Ana Souza",
      phone: "(11) 98888-7777",
      size: "M",
      customName: "ANA",
      customNumber: "10",
      teamId: TEAM,
    });
  });

  it("não anota interesse de produto inativo ou que já tem link", () => {
    expect(() => validateInterest({ ...base, productActive: false })).toThrow(
      /ainda não está recebendo/,
    );
    expect(() => validateInterest({ ...base, productHasLink: true })).toThrow(
      /loja da WĒV/,
    );
  });

  it("pede telefone com DDD e o time na vitrine da liga", () => {
    expect(() => validateInterest({ ...base, phone: "123" })).toThrow(/DDD/);
    expect(() =>
      validateInterest({
        ...base,
        productTeamId: null,
        teamId: "",
        kind: "cap",
        customName: "",
        customNumber: "",
        size: "",
      }),
    ).toThrow(/Escolha o time/);
  });

  it("na camisa, nome e número são obrigatórios", () => {
    expect(() => validateInterest({ ...base, customNumber: "" })).toThrow(
      /número da camisa/,
    );
    expect(() => validateInterest({ ...base, size: "" })).toThrow(/tamanho/);
  });
});

describe("CSV e limite", () => {
  it("exporta em pt-BR e escapa fórmula de planilha", () => {
    const csv = interestsToCsv([
      {
        createdAt: new Date("2026-03-15T15:00:00.000Z"),
        buyerName: "=Ana",
        phone: "11988887777",
        teamName: "Tormento",
        productLabel: "Camisa de jogo · Tormento",
        size: "G",
        customName: "ANA",
        customNumber: "9",
      },
    ]);
    expect(csv.startsWith("\uFEFFData;Nome;Telefone;")).toBe(true);
    expect(csv).toContain("15/03/2026");
    expect(csv).toContain("'=Ana");
    expect(csv).toContain("Camisa de jogo · Tormento");
  });

  it("bloqueia depois do limite e libera fora da janela", () => {
    const allow = createHitLimiter(2, 1_000);
    expect(allow("1.1.1.1", 0)).toBe(true);
    expect(allow("1.1.1.1", 10)).toBe(true);
    expect(allow("1.1.1.1", 20)).toBe(false);
    expect(allow("1.1.1.1", 1_100)).toBe(true);
  });

  it("separa o limite por telefone quando o IP do proxy é o mesmo", () => {
    const proxy = "10.0.0.8";
    const ana = interestRateLimitKey(proxy, "(11) 98888-7777");
    const bia = interestRateLimitKey(proxy, "11977776666");
    expect(ana).not.toBe(bia);
    expect(interestRateLimitKey(proxy, "(11) 98888-7777")).toBe(
      interestRateLimitKey(proxy, "11988887777"),
    );
    const allow = createHitLimiter(1, 1_000);
    expect(allow(ana, 0)).toBe(true);
    expect(allow(ana, 10)).toBe(false);
    expect(allow(bia, 10)).toBe(true);
  });
});
