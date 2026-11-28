import { describe, expect, it } from "vitest";
import {
  awardsAreFrozen,
  blendRating,
  selectAwards,
  type RatedPlayer,
} from "./award-rules.js";

const players: RatedPlayer[] = [
  { playerId: "a", teamId: "t1", nickname: "Ana", rating: 8.2, starter: true, minutes: 40 },
  { playerId: "b", teamId: "t1", nickname: "Bia", rating: 7.4, starter: true, minutes: 40 },
  { playerId: "c", teamId: "t2", nickname: "Caio", rating: 6.1, starter: false, minutes: 20 },
  { playerId: "d", teamId: "t2", nickname: "Duda", rating: 4.2, starter: false, minutes: 8 },
  { playerId: "e", teamId: "t1", nickname: "Eva", rating: 5.0, starter: true, minutes: 12 },
];

describe("nota final e premiações", () => {
  it("mistura fórmula e votos no peso pedido e cai na fórmula sem votos", () => {
    expect(blendRating(8, 6, 50)).toBe(7);
    expect(blendRating(8.2, null, 50)).toBe(8.2);
    expect(blendRating(9, 5, 0)).toBe(5);
  });

  it("escolhe craque, top 3, top 5 e a bola murcha entre quem jogou o mínimo", () => {
    const awards = selectAwards(players, 15);
    expect(awards.find((award) => award.kind === "craque")).toMatchObject({
      playerId: "a",
      rank: 1,
    });
    expect(
      awards.filter((award) => award.kind === "top3").map((award) => award.playerId),
    ).toEqual(["a", "b", "c"]);
    expect(
      awards.filter((award) => award.kind === "top5").map((award) => award.playerId),
    ).toEqual(["a", "b", "c", "e", "d"]);
    expect(awards.find((award) => award.kind === "bola_murcha")?.playerId).toBe("e");
  });

  it("não troca uma premiação que já foi registrada", () => {
    expect(awardsAreFrozen(0)).toBe(false);
    expect(awardsAreFrozen(4)).toBe(true);
  });
});
