import { describe, expect, it } from "vitest";
import { resolveKickoffInput, saoPauloLocalToUtc } from "./kickoff.js";

describe("horário da partida em America/Sao_Paulo", () => {
  it("converte 19:30 de Brasília para 22:30 UTC no mesmo dia", () => {
    expect(saoPauloLocalToUtc("2026-11-30", "19:30").toISOString()).toBe(
      "2026-11-30T22:30:00.000Z",
    );
  });

  it("um horário depois das 21h em Brasília cai no dia seguinte em UTC", () => {
    expect(saoPauloLocalToUtc("2026-11-30", "22:00").toISOString()).toBe(
      "2026-12-01T01:00:00.000Z",
    );
  });

  it("sem horário grava só a data, meia-noite UTC", () => {
    const resolved = resolveKickoffInput("2026-11-30", "");
    expect(resolved.hasKickoffTime).toBe(false);
    expect(resolved.date.toISOString()).toBe("2026-11-30T00:00:00.000Z");
  });

  it("ISO meia-noite continua sendo data sem horário", () => {
    const resolved = resolveKickoffInput("2026-11-30T00:00:00.000Z");
    expect(resolved.hasKickoffTime).toBe(false);
  });
});
