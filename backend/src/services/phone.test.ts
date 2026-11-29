import { describe, expect, it } from "vitest";
import {
  formatBrazilMobile,
  nationalMobileDigits,
  normalizeBrazilMobile,
} from "./phone.js";

describe("celular brasileiro", () => {
  it("normaliza máscara, dígitos e E.164 para +55", () => {
    expect(normalizeBrazilMobile("(11) 98888-7777")).toBe("+5511988887777");
    expect(normalizeBrazilMobile("11988887777")).toBe("+5511988887777");
    expect(normalizeBrazilMobile("+55 11 98888-7777")).toBe("+5511988887777");
    expect(normalizeBrazilMobile("5511988887777")).toBe("+5511988887777");
  });

  it("recusa fixo, DDD inválido e número curto", () => {
    expect(normalizeBrazilMobile("(11) 3333-4444")).toBeNull();
    expect(normalizeBrazilMobile("1133334444")).toBeNull();
    expect(normalizeBrazilMobile("(00) 98888-7777")).toBeNull();
    expect(normalizeBrazilMobile("988887777")).toBeNull();
    expect(normalizeBrazilMobile("")).toBeNull();
  });

  it("mostra a máscara e o número nacional do Asaas", () => {
    expect(formatBrazilMobile("+5511988887777")).toBe("(11) 98888-7777");
    expect(nationalMobileDigits("+55 (11) 98888-7777")).toBe("11988887777");
  });
});
