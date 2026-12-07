import { describe, expect, it } from "vitest";
import { eventPlayerId, playerIdFromLineupRow } from "./live-event-player";

const lineup = [
  { id: "lineup-row", playerId: "player-real" },
  { id: "lineup-in", playerId: "player-in" },
];

describe("jogador enviado na súmula", () => {
  it("usa o id do jogador, não o id da linha da escalação", () => {
    expect(eventPlayerId(lineup[0])).toBe("player-real");
    expect(eventPlayerId(lineup[0])).not.toBe(lineup[0].id);
  });

  it("resolve assistência e quem entra a partir da linha escolhida", () => {
    expect(playerIdFromLineupRow(lineup, "lineup-in")).toBe("player-in");
    expect(playerIdFromLineupRow(lineup, "none")).toBeNull();
    expect(playerIdFromLineupRow(lineup, "sumiu")).toBeNull();
  });
});
