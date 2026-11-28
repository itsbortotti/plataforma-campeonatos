export type AwardKind = "craque" | "top3" | "top5" | "bola_murcha";

export type RatedPlayer = {
  playerId: string;
  teamId: string;
  nickname: string;
  rating: number;
  starter: boolean;
  minutes: number;
};

export type SelectedAward = {
  kind: AwardKind;
  rank: number;
  playerId: string;
  teamId: string;
  rating: number;
};

export function clampRating(value: number): number {
  return Math.round(Math.min(10, Math.max(3, value)) * 10) / 10;
}

/** Sem votos, a nota final é a fórmula. Com votos, mistura pelo peso (50 = metade cada). */
export function blendRating(
  formula: number,
  voteAverage: number | null,
  formulaWeightPercent: number,
): number {
  if (voteAverage == null || Number.isNaN(voteAverage)) return clampRating(formula);
  const weight = Math.min(100, Math.max(0, formulaWeightPercent)) / 100;
  return clampRating(weight * formula + (1 - weight) * voteAverage);
}

function byRatingDesc(a: RatedPlayer, b: RatedPlayer): number {
  return b.rating - a.rating || a.nickname.localeCompare(b.nickname, "pt-BR");
}

function byRatingAsc(a: RatedPlayer, b: RatedPlayer): number {
  return a.rating - b.rating || a.nickname.localeCompare(b.nickname, "pt-BR");
}

/**
 * Premiações a partir da nota final já gravada.
 * Bola murcha: menor nota entre titulares ou quem jogou o mínimo de minutos.
 * Se houver outro elegível, o craque não leva também a bola murcha.
 */
export function selectAwards(
  players: RatedPlayer[],
  minMinutes: number,
): SelectedAward[] {
  if (players.length === 0) return [];
  const ranked = [...players].sort(byRatingDesc);
  const awards: SelectedAward[] = [];
  const craque = ranked[0]!;
  awards.push({
    kind: "craque",
    rank: 1,
    playerId: craque.playerId,
    teamId: craque.teamId,
    rating: craque.rating,
  });
  ranked.slice(0, 3).forEach((player, index) => {
    awards.push({
      kind: "top3",
      rank: index + 1,
      playerId: player.playerId,
      teamId: player.teamId,
      rating: player.rating,
    });
  });
  ranked.slice(0, 5).forEach((player, index) => {
    awards.push({
      kind: "top5",
      rank: index + 1,
      playerId: player.playerId,
      teamId: player.teamId,
      rating: player.rating,
    });
  });

  const eligible = players.filter(
    (player) => player.starter || player.minutes >= minMinutes,
  );
  const pool = eligible.length > 0 ? eligible : players;
  const withoutCraque =
    pool.length > 1 ? pool.filter((player) => player.playerId !== craque.playerId) : pool;
  const murcha = [...withoutCraque].sort(byRatingAsc)[0];
  if (murcha) {
    awards.push({
      kind: "bola_murcha",
      rank: 1,
      playerId: murcha.playerId,
      teamId: murcha.teamId,
      rating: murcha.rating,
    });
  }
  return awards;
}

/** Premiação já publicada não é regravada. */
export function awardsAreFrozen(existingCount: number): boolean {
  return existingCount > 0;
}
