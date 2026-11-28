"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { apiGet, apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";

type Arrival = "on_time" | "late" | "none";
type Attendance = "presence" | "no_show" | "none";

type PlayerMark = {
  playerId: string;
  name: string;
  nickname: string;
  teamName: string;
  arrival: "on_time" | "late" | null;
  helpPoints: number | null;
  attendance: "presence" | "no_show" | null;
};

type Context = {
  match: {
    id: string;
    label: string;
    monthKey: string;
    monthClosed: boolean;
  };
  settings: {
    onTimePoints: number;
    latePoints: number;
    presencePoints: number;
    noShowPoints: number;
    helpCapPerMatch: number;
    helpChoices: number[];
  };
  players: PlayerMark[];
};

type Draft = {
  arrival: Arrival;
  helpPoints: number;
  attendance: Attendance;
};

const selectClass =
  "h-8 w-full min-w-[7.5rem] rounded-lg border border-input bg-transparent px-2 text-sm";

function signed(points: number) {
  return points > 0 ? `+${points}` : String(points);
}

export function MarksEditor({
  matchId,
  mode,
}: {
  matchId: string;
  mode: "admin" | "captain";
}) {
  const [context, setContext] = useState<Context | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const base =
    mode === "admin"
      ? `/api/admin/community/matches/${matchId}`
      : `/api/captain/community/matches/${matchId}`;

  useEffect(() => {
    let cancelled = false;
    setContext(null);
    setError(null);
    apiGet<Context>(base)
      .then((data) => {
        if (cancelled) return;
        setContext(data);
        const next: Record<string, Draft> = {};
        for (const player of data.players) {
          next[player.playerId] = {
            arrival: player.arrival ?? "none",
            helpPoints: player.helpPoints ?? 0,
            attendance: player.attendance ?? "none",
          };
        }
        setDrafts(next);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Não foi possível carregar o jogo.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [base]);

  function update(playerId: string, patch: Partial<Draft>) {
    setDrafts((current) => ({
      ...current,
      [playerId]: { ...current[playerId], ...patch },
    }));
  }

  async function save() {
    if (!context) return;
    setBusy(true);
    try {
      const saved = await apiPost<Context>(`${base}/marks`, {
        marks: context.players.map((player) => ({
          playerId: player.playerId,
          arrival: drafts[player.playerId]?.arrival ?? "none",
          helpPoints: drafts[player.playerId]?.helpPoints ?? 0,
          attendance: drafts[player.playerId]?.attendance ?? "none",
        })),
      });
      setContext(saved);
      toast.success("Lançamentos salvos.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!context) return <p className="text-sm text-muted-foreground">Carregando jogo...</p>;

  const { settings } = context;

  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-semibold">{context.match.label}</h3>
        <p className="text-sm text-muted-foreground">
          Chegar na hora {signed(settings.onTimePoints)}, atrasar {signed(settings.latePoints)},
          aparecer {signed(settings.presencePoints)}, faltar sem avisar {signed(settings.noShowPoints)}.
          Ajuda com teto de {settings.helpCapPerMatch} ponto(s) por pessoa neste jogo.
        </p>
      </div>
      {context.match.monthClosed ? (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          O mês deste jogo já foi fechado. Os lançamentos não podem mudar.
        </p>
      ) : null}
      {context.players.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhum jogador na escalação ou no elenco deste jogo.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border/50">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left">
              <tr>
                <th className="px-3 py-2 font-medium">Jogador</th>
                <th className="px-3 py-2 font-medium">Pontualidade</th>
                <th className="px-3 py-2 font-medium">Ajuda</th>
                <th className="px-3 py-2 font-medium">Presença</th>
              </tr>
            </thead>
            <tbody>
              {context.players.map((player) => {
                const draft = drafts[player.playerId] ?? {
                  arrival: "none" as Arrival,
                  helpPoints: 0,
                  attendance: "none" as Attendance,
                };
                return (
                  <tr key={player.playerId} className="border-t border-border/40">
                    <td className="px-3 py-2">
                      <div className="font-medium">{player.nickname}</div>
                      <div className="text-xs text-muted-foreground">
                        {player.name}
                        {player.teamName ? ` · ${player.teamName}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <select
                        className={selectClass}
                        value={draft.arrival}
                        disabled={context.match.monthClosed}
                        onChange={(event) =>
                          update(player.playerId, { arrival: event.target.value as Arrival })
                        }
                      >
                        <option value="none">—</option>
                        <option value="on_time">Na hora ({signed(settings.onTimePoints)})</option>
                        <option value="late">Atrasou ({signed(settings.latePoints)})</option>
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <select
                        className={selectClass}
                        value={String(draft.helpPoints)}
                        disabled={context.match.monthClosed}
                        onChange={(event) =>
                          update(player.playerId, { helpPoints: Number(event.target.value) })
                        }
                      >
                        <option value="0">—</option>
                        {settings.helpChoices.map((points) => (
                          <option key={points} value={points}>
                            {signed(points)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <select
                        className={selectClass}
                        value={draft.attendance}
                        disabled={context.match.monthClosed}
                        onChange={(event) =>
                          update(player.playerId, {
                            attendance: event.target.value as Attendance,
                          })
                        }
                      >
                        <option value="none">—</option>
                        <option value="presence">
                          Apareceu ({signed(settings.presencePoints)})
                        </option>
                        <option value="no_show">
                          Faltou sem avisar ({signed(settings.noShowPoints)})
                        </option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Button type="button" disabled={busy || context.match.monthClosed} onClick={() => void save()}>
        {busy ? "Salvando..." : "Salvar lançamentos"}
      </Button>
    </div>
  );
}
