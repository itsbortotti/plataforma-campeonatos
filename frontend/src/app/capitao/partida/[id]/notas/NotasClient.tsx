"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { apiPut } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type BallotPlayer = {
  playerId: string;
  nickname: string;
  position: string;
  shirtNumber: number;
  teamShort: string;
  myScore: number | null;
};

export function NotasClient({
  matchId,
  canVote,
  reason,
  players,
}: {
  matchId: string;
  canVote: boolean;
  reason: string | null;
  players: BallotPlayer[];
}) {
  const router = useRouter();
  const [scores, setScores] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      players.map((player) => [
        player.playerId,
        player.myScore == null ? "" : player.myScore.toFixed(1),
      ]),
    ),
  );
  const [busy, setBusy] = useState(false);

  async function submit() {
    const payload = players.map((player) => ({
      playerId: player.playerId,
      score: Number(String(scores[player.playerId] ?? "").replace(",", ".")),
    }));
    if (payload.some((item) => !Number.isFinite(item.score))) {
      toast.error("Preencha a nota de quem atuou, de 3,0 a 10,0.");
      return;
    }
    setBusy(true);
    try {
      await apiPut(`/api/captain/matches/${matchId}/votes`, { scores: payload });
      toast.success("Notas enviadas");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao salvar");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {reason ? <p className="text-sm text-muted-foreground">{reason}</p> : null}
      {players.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ninguém atuou nesta partida ainda.</p>
      ) : (
        <ul className="divide-y divide-border/40 rounded-xl border border-border/50">
          {players.map((player) => (
            <li key={player.playerId} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate">
                  {player.nickname}
                  <span className="ml-2 text-[10px] text-muted-foreground">
                    {player.position} · {player.teamShort}
                  </span>
                </p>
              </div>
              <Input
                className="w-24 text-right"
                inputMode="decimal"
                disabled={!canVote || busy}
                value={scores[player.playerId] ?? ""}
                onChange={(event) =>
                  setScores((current) => ({
                    ...current,
                    [player.playerId]: event.target.value,
                  }))
                }
                placeholder="7,0"
              />
            </li>
          ))}
        </ul>
      )}
      {canVote ? (
        <div className="flex justify-end">
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? "Enviando..." : "Enviar notas"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
