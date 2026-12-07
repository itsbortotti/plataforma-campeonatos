/** Jogador da súmula. `id` é a linha da escalação; o evento aponta para `playerId`. */
export type LineupEventPlayer = {
  id: string;
  playerId: string;
};

export function eventPlayerId(player: LineupEventPlayer): string {
  return player.playerId;
}

export function playerIdFromLineupRow(
  lineup: LineupEventPlayer[],
  rowId: string | null | undefined,
): string | null {
  if (!rowId || rowId === "none") return null;
  return lineup.find((player) => player.id === rowId)?.playerId ?? null;
}
