"use server";

import { revalidatePath } from "next/cache";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "@/lib/api-server";

export type AddEventInput = {
  matchId: string;
  teamId: string;
  type: string;
  elapsedSeconds: number;
  playerId: string;
  assistPlayerId?: string;
  playerInId?: string;
  description?: string;
};

async function refresh(matchId: string) {
  revalidatePath(`/admin/partidas/${matchId}/live`);
  revalidatePath(`/admin/partidas/${matchId}`);
}

export async function startTimer(
  matchId: string,
  half: "first" | "second" | string,
) {
  try {
    const halfStartedAt = new Date().toISOString();
    await apiPatch(`/api/admin/matches/${matchId}/timer`, {
      isRunning: true,
      currentHalf: half,
      halfStartedAt,
    });
    if (half === "first") {
      await apiPatch(`/api/admin/matches/${matchId}`, { status: "live" });
    }
    await refresh(matchId);
    return {
      success: true as const,
      error: null as string | null,
      halfStartedAt,
      half,
    };
  } catch (e) {
    return {
      success: false as const,
      error: e instanceof Error ? e.message : "Erro ao iniciar cronômetro",
      halfStartedAt: null as string | null,
      half,
    };
  }
}

export async function stopTimer(matchId: string) {
  const detail = await apiGet<{
    timer: { elapsedSeconds: number; halfStartedAt: string | null; isRunning: boolean } | null;
  }>(`/api/matches/${matchId}`);
  let elapsed = detail.timer?.elapsedSeconds ?? 0;
  if (detail.timer?.isRunning && detail.timer.halfStartedAt) {
    elapsed += Math.floor(
      (Date.now() - new Date(detail.timer.halfStartedAt).getTime()) / 1000,
    );
  }
  await apiPatch(`/api/admin/matches/${matchId}/timer`, {
    isRunning: false,
    elapsedSeconds: elapsed,
    halfStartedAt: null,
  });
  await refresh(matchId);
}

export async function setHalftime(matchId: string) {
  await stopTimer(matchId);
  await apiPatch(`/api/admin/matches/${matchId}`, { status: "halftime" });
  await apiPatch(`/api/admin/matches/${matchId}/timer`, {
    currentHalf: "second",
    elapsedSeconds: 0,
  });
  await refresh(matchId);
}

export async function startSecondHalf(matchId: string) {
  try {
    await apiPatch(`/api/admin/matches/${matchId}`, { status: "live" });
    return await startTimer(matchId, "second");
  } catch (e) {
    return {
      success: false as const,
      error: e instanceof Error ? e.message : "Erro ao iniciar 2º tempo",
      halfStartedAt: null as string | null,
      half: "second",
    };
  }
}

export async function endMatch(matchId: string) {
  try {
    await stopTimer(matchId);
    await apiPatch(`/api/admin/matches/${matchId}`, { status: "finished" });
    await refresh(matchId);
    return {
      success: true as const,
      error: null as string | null,
      season: {
        seasonEnded: false,
        decidedByPenalties: false,
        championTeamName: null as string | null,
      },
    };
  } catch (e) {
    return {
      success: false as const,
      error: e instanceof Error ? e.message : "Erro",
      season: {
        seasonEnded: false,
        decidedByPenalties: false,
        championTeamName: null as string | null,
      },
    };
  }
}

const SCORE_EVENT_TYPES = new Set(["goal", "penalty_goal", "own_goal"]);

type MatchSides = {
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number | null;
  awayScore: number | null;
};

type Score = { homeScore: number; awayScore: number };

function scoreAfterGoal(match: MatchSides, input: AddEventInput): Score {
  let homeScore = match.homeScore ?? 0;
  let awayScore = match.awayScore ?? 0;
  if (input.type === "own_goal") {
    if (input.teamId === match.homeTeamId) awayScore += 1;
    else homeScore += 1;
  } else if (input.teamId === match.homeTeamId) {
    homeScore += 1;
  } else {
    awayScore += 1;
  }
  return { homeScore, awayScore };
}

async function readMatchScore(matchId: string) {
  const detail = await apiGet<{ match: MatchSides }>(`/api/matches/${matchId}`);
  return detail.match;
}

function sameScore(match: MatchSides, score: Score) {
  return (
    (match.homeScore ?? 0) === score.homeScore &&
    (match.awayScore ?? 0) === score.awayScore
  );
}

/**
 * "saved" — placar já conta o gol.
 * "unchanged" — o placar não mudou (dá para apagar o lance e tentar de novo).
 * "unknown" — o PATCH pode ter gravado, mas a leitura seguinte falhou.
 */
async function applyGoalScore(
  input: AddEventInput,
): Promise<"saved" | "unchanged" | "unknown"> {
  let next: Score;
  try {
    next = scoreAfterGoal(await readMatchScore(input.matchId), input);
  } catch {
    return "unchanged";
  }
  try {
    await apiPatch(`/api/admin/matches/${input.matchId}`, next);
    return "saved";
  } catch {
    // A resposta pode falhar depois que o placar já foi gravado.
  }
  try {
    const match = await readMatchScore(input.matchId);
    return sameScore(match, next) ? "saved" : "unchanged";
  } catch {
    return "unknown";
  }
}

export async function addEvent(input: AddEventInput) {
  const fallback = "Não foi possível registrar o lance.";
  let createdId: string;
  try {
    const created = await apiPost<{ id: string }>(
      `/api/admin/matches/${input.matchId}/events`,
      {
        type: input.type,
        elapsedSeconds: input.elapsedSeconds,
        teamId: input.teamId,
        playerId: input.playerId,
        assistPlayerId: input.assistPlayerId ?? null,
        playerInId: input.playerInId ?? null,
        description: input.description ?? null,
      },
    );
    createdId = created.id;
  } catch (e) {
    return {
      success: false as const,
      persisted: false as const,
      error: e instanceof Error ? e.message : fallback,
    };
  }

  if (SCORE_EVENT_TYPES.has(input.type)) {
    const scored = await applyGoalScore(input);
    if (scored !== "saved") {
      // O lance já existe. Apaga só quando o placar não mudou, para um novo
      // confirme não inserir outra linha nem somar o gol de novo.
      if (scored === "unchanged") {
        try {
          await apiDelete(`/api/admin/events/${createdId}`);
          return {
            success: false as const,
            persisted: false as const,
            error: "Não foi possível atualizar o placar.",
          };
        } catch {
          return {
            success: false as const,
            persisted: true as const,
            error:
              "O lance foi salvo, mas o placar não atualizou. Não confirme de novo.",
          };
        }
      }
      return {
        success: false as const,
        persisted: true as const,
        error: "O lance foi salvo. Não confirme de novo — confira o placar.",
      };
    }
  }

  try {
    await refresh(input.matchId);
  } catch {
    // Lance e placar já estão gravados. Falha ao revalidar não é lance perdido.
  }
  return { success: true as const, error: null as string | null };
}

export async function removeEvent(matchId: string, eventId: string) {
  try {
    await apiDelete(`/api/admin/events/${eventId}`);
  } catch (e) {
    return {
      success: false as const,
      error:
        e instanceof Error ? e.message : "Não foi possível apagar o lance.",
    };
  }
  try {
    await refresh(matchId);
  } catch {
    // O lance já foi apagado. Falha ao revalidar não devolve o evento.
  }
  return { success: true as const, error: null as string | null };
}

export async function removePenaltyKick(matchId: string, kickId: string) {
  try {
    const detail = await apiGet<{
      penalties: Array<{
        id: string;
        teamId: string;
        playerId: string;
        scored: boolean;
        shootOrder: number;
      }>;
    }>(`/api/matches/${matchId}`);
    const kicks = detail.penalties
      .filter((k) => k.id !== kickId)
      .map((k) => ({
        teamId: k.teamId,
        playerId: k.playerId,
        scored: k.scored,
        shootOrder: k.shootOrder,
      }));
    await apiPut(`/api/admin/matches/${matchId}/penalties`, { kicks });
    await refresh(matchId);
    return { success: true as const };
  } catch (e) {
    return {
      success: false as const,
      error: e instanceof Error ? e.message : "Erro",
    };
  }
}

export async function addPenaltyKick(input: {
  matchId: string;
  teamId: string;
  playerId: string;
  scored: boolean;
}) {
  try {
    const detail = await apiGet<{
      penalties: Array<{
        id: string;
        teamId: string;
        playerId: string;
        scored: boolean;
        shootOrder: number;
      }>;
    }>(`/api/matches/${input.matchId}`);
    const nextOrder =
      detail.penalties.reduce((m, k) => Math.max(m, k.shootOrder), 0) + 1;
    const kicks = [
      ...detail.penalties.map((k) => ({
        teamId: k.teamId,
        playerId: k.playerId,
        scored: k.scored,
        shootOrder: k.shootOrder,
      })),
      {
        teamId: input.teamId,
        playerId: input.playerId,
        scored: input.scored,
        shootOrder: nextOrder,
      },
    ];
    await apiPut(`/api/admin/matches/${input.matchId}/penalties`, { kicks });
    await refresh(input.matchId);
    return { success: true as const };
  } catch (e) {
    return {
      success: false as const,
      error: e instanceof Error ? e.message : "Erro",
    };
  }
}
