type StatRow = {
  goals: number;
  assists: number;
  player: { nickname: string } | null;
};

/** Artilharia e assistências: só quem marcou, na ordem, sem buraco na numeração. */
export function rankedStats<T extends StatRow>(stats: T[], type: "goals" | "assists"): T[] {
  return stats
    .filter((row) => row.player && (type === "goals" ? row.goals : row.assists) > 0)
    .sort((a, b) => {
      const diff = type === "goals" ? b.goals - a.goals : b.assists - a.assists;
      return diff || a.player!.nickname.localeCompare(b.player!.nickname, "pt-BR");
    });
}
