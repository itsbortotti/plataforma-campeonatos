import { describe, expect, it } from "vitest";
import {
  TIE_BREAK_RULE,
  assertSettings,
  buildBoard,
  describeRules,
  dueDateKickoffCutoff,
  entryInMonth,
  helpChoiceAllowed,
  monthKeyOf,
  monthWindow,
  nextKickoffOnOrAfter,
  nextMonthKey,
  paidBeforeNextRound,
  rankEntries,
  ratingVoteOnTime,
  type LedgerRow,
  type ScoreSettings,
} from "./ranking.js";

const defaults: ScoreSettings = {
  onTimePoints: 1,
  latePoints: -1,
  paidOnTimePoints: 2,
  ratingVotePoints: 1,
  ratingVoteDeadlineHours: 48,
  referralPoints: 3,
  helpLowPoints: 1,
  helpHighPoints: 2,
  helpCapPerMatch: 2,
  presencePoints: 1,
  noShowPoints: -3,
  councilBonusPoints: 2,
};

function row(partial: Partial<LedgerRow> & Pick<LedgerRow, "playerId" | "name" | "kind" | "points">): LedgerRow {
  return {
    nickname: partial.nickname ?? partial.name,
    teamName: partial.teamName ?? null,
    occurredAt: partial.occurredAt ?? new Date("2026-11-10T15:00:00.000Z"),
    ...partial,
  };
}

describe("mês em America/Sao_Paulo", () => {
  it("vira o mês às 00:00 de Brasília, não em UTC", () => {
    const before = new Date("2026-03-01T02:30:00.000Z");
    const after = new Date("2026-03-01T03:00:00.000Z");
    expect(monthKeyOf(before)).toBe("2026-02");
    expect(monthKeyOf(after)).toBe("2026-03");
    expect(entryInMonth(before, "2026-02")).toBe(true);
    expect(entryInMonth(before, "2026-03")).toBe(false);
    expect(entryInMonth(after, "2026-03")).toBe(true);
  });

  it("o fim do mês é exclusivo", () => {
    const { end } = monthWindow("2026-11");
    expect(entryInMonth(new Date(end.getTime() - 1), "2026-11")).toBe(true);
    expect(entryInMonth(end, "2026-11")).toBe(false);
    expect(nextMonthKey("2026-11")).toBe("2026-12");
    expect(nextMonthKey("2026-12")).toBe("2027-01");
  });
});

describe("desempate", () => {
  it("prioriza pontos, depois pontualidade e presença, depois o nome", () => {
    const ranked = rankEntries([
      row({ playerId: "b", name: "Bruno", kind: "paid_on_time", points: 2 }),
      row({ playerId: "c", name: "Carla", kind: "referral", points: 3 }),
      row({ playerId: "c", name: "Carla", kind: "late", points: -1 }),
      row({ playerId: "a", name: "Ana", kind: "on_time", points: 1 }),
      row({ playerId: "a", name: "Ana", kind: "presence", points: 1 }),
      row({ playerId: "d", name: "Álvaro", kind: "referral", points: 2 }),
    ]);
    expect(ranked.map((player) => player.name)).toEqual([
      "Ana",
      "Álvaro",
      "Bruno",
      "Carla",
    ]);
    expect(ranked[0]?.tieBreakPoints).toBe(2);
    expect(ranked[1]?.tieBreakPoints).toBe(0);
    expect(ranked[3]?.points).toBe(2);
    expect(ranked[3]?.tieBreakPoints).toBe(-1);
  });

  it("escreve a regra de desempate na descrição", () => {
    const rules = describeRules(defaults);
    expect(TIE_BREAK_RULE).toMatch(/pontualidade/);
    expect(TIE_BREAK_RULE).toMatch(/ordem alfabética/);
    expect(rules.find((rule) => rule.id === "paid_on_time")?.pointsLabel).toBe("+2");
    expect(rules.find((rule) => rule.id === "no_show")?.pointsLabel).toBe("-3");
    expect(rules.find((rule) => rule.id === "help")?.detail).toMatch(/Teto de 2/);
  });
});

describe("regras de lançamento", () => {
  it("só aceita ajuda dentro do teto e dos valores da tabela", () => {
    expect(helpChoiceAllowed(1, defaults)).toBe(true);
    expect(helpChoiceAllowed(2, defaults)).toBe(true);
    expect(helpChoiceAllowed(3, defaults)).toBe(false);
    expect(helpChoiceAllowed(2, { ...defaults, helpCapPerMatch: 1, helpHighPoints: 1 })).toBe(false);
  });

  it("recusa teto menor que o valor de ajuda", () => {
    expect(assertSettings({ ...defaults, helpCapPerMatch: 1 })).toMatch(/teto/i);
    expect(assertSettings(defaults)).toBeNull();
  });

  it("o vencimento começa à meia-noite de Brasília, não em UTC", () => {
    const due = new Date("2026-12-10T00:00:00.000Z");
    const cutoff = dueDateKickoffCutoff(due);
    expect(cutoff.toISOString()).toBe("2026-12-10T03:00:00.000Z");
    const nightBefore = new Date("2026-12-10T01:00:00.000Z");
    expect(nightBefore.getTime() < cutoff.getTime()).toBe(true);
  });

  it("partida só com data no vencimento é o próximo apito", () => {
    const due = new Date("2026-12-10T00:00:00.000Z");
    const dateOnly = {
      date: new Date("2026-12-10T00:00:00.000Z"),
      hasKickoffTime: false,
    };
    const later = {
      date: new Date("2026-12-17T22:00:00.000Z"),
      hasKickoffTime: true,
    };
    const nightBefore = {
      date: new Date("2026-12-10T01:00:00.000Z"),
      hasKickoffTime: true,
    };
    expect(nextKickoffOnOrAfter(due, [dateOnly, later])?.toISOString()).toBe(
      "2026-12-10T03:00:00.000Z",
    );
    expect(nextKickoffOnOrAfter(due, [nightBefore, later])?.toISOString()).toBe(
      "2026-12-17T22:00:00.000Z",
    );
    expect(nextKickoffOnOrAfter(due, [nightBefore])).toBeNull();
  });

  it("apito real na véspera ganha de uma partida só com data no dia seguinte", () => {
    const due = new Date("2026-12-09T00:00:00.000Z");
    expect(
      nextKickoffOnOrAfter(due, [
        { date: new Date("2026-12-10T00:00:00.000Z"), hasKickoffTime: false },
        { date: new Date("2026-12-10T01:00:00.000Z"), hasKickoffTime: true },
      ])?.toISOString(),
    ).toBe("2026-12-10T01:00:00.000Z");
  });

  it("pagar em dia exige apito futuro", () => {
    const kickoff = new Date("2026-11-15T22:00:00.000Z");
    expect(paidBeforeNextRound(new Date("2026-11-15T21:59:00.000Z"), kickoff)).toBe(true);
    expect(paidBeforeNextRound(kickoff, kickoff)).toBe(false);
    expect(paidBeforeNextRound(kickoff, null)).toBe(false);
  });

  it("o voto nas notas vale até o prazo, inclusive no limite", () => {
    const match = new Date("2026-11-10T22:00:00.000Z");
    expect(ratingVoteOnTime(new Date("2026-11-12T22:00:00.000Z"), match, 48)).toBe(true);
    expect(ratingVoteOnTime(new Date("2026-11-12T22:00:01.000Z"), match, 48)).toBe(false);
  });
});

describe("histórico", () => {
  const now = new Date("2026-11-20T15:00:00.000Z");

  it("mostra o campeão fechado e o líder provisório dos meses abertos", () => {
    const board = buildBoard({
      now,
      focusMonth: "2026-11",
      closes: [
        {
          monthKey: "2026-10",
          championPlayerId: "a",
          championName: "Ana",
          championNickname: "Aninha",
          championPoints: 5,
          tieBreakPoints: 2,
          prizeMonth: "2026-11",
          waived: true,
          prizeNote: "Isenção registrada.",
        },
      ],
      entries: [
        row({
          playerId: "b",
          name: "Bruno",
          kind: "council_bonus",
          points: 2,
          occurredAt: new Date("2026-11-05T15:00:00.000Z"),
        }),
        row({
          playerId: "a",
          name: "Ana",
          kind: "on_time",
          points: 1,
          occurredAt: new Date("2026-09-05T15:00:00.000Z"),
        }),
      ],
    });

    expect(board.isCurrent).toBe(true);
    expect(board.closed).toBe(false);
    expect(board.ranking[0]?.name).toBe("Bruno");
    expect(board.champion?.provisional).toBe(true);
    expect(board.history.map((month) => month.month)).toEqual(["2026-10", "2026-09"]);
    expect(board.history[0]?.championNickname).toBe("Aninha");
    expect(board.history[0]?.closed).toBe(true);
    expect(board.history[1]?.provisional).toBe(true);
    expect(board.history[1]?.championName).toBe("Ana");
  });
});
