"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Summary = {
  settings: {
    votingWindowHours: number;
    formulaWeightPercent: number;
    bolaMurchaMinMinutes: number;
  };
  window: {
    status: string;
    opensAt: string;
    closesAt: string;
    formulaWeightPercent: number;
    publishedAt: string | null;
  } | null;
  voters: Array<{ id: string; userId: string; label: string; voted: boolean }>;
  players: Array<{
    playerId: string;
    nickname: string;
    calculatedRating: number | null;
    rating: number | null;
    voteAverage: number | null;
    voteCount: number;
    suggested: number | null;
  }>;
  awards: Array<{ id: string; kind: string; rank: number; nickname: string | null; rating: number }>;
};

type UserOption = { id: string; email: string; displayName: string | null };

const STATUS_LABEL: Record<string, string> = {
  open: "Aberta",
  closed: "Fechada",
  published: "Publicada",
};

const AWARD_LABEL: Record<string, string> = {
  craque: "Craque",
  top3: "Top 3",
  top5: "Top 5",
  bola_murcha: "Bola murcha",
};

export function MatchVotingPanel({
  matchId,
  seasonId,
}: {
  matchId: string;
  seasonId: string;
}) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [userId, setUserId] = useState("");
  const [weight, setWeight] = useState("50");
  const [defaultWeight, setDefaultWeight] = useState("50");
  const [hours, setHours] = useState("48");
  const [minutes, setMinutes] = useState("15");
  const [busy, setBusy] = useState(false);

  async function load() {
    const data = await apiGet<Summary>(`/api/admin/matches/${matchId}/voting`);
    setSummary(data);
    setWeight(String(data.window?.formulaWeightPercent ?? data.settings.formulaWeightPercent));
    setDefaultWeight(String(data.settings.formulaWeightPercent));
    setHours(String(data.settings.votingWindowHours));
    setMinutes(String(data.settings.bolaMurchaMinMinutes));
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [data, people] = await Promise.all([
          apiGet<Summary>(`/api/admin/matches/${matchId}/voting`),
          apiGet<UserOption[]>("/api/admin/users?all=1"),
        ]);
        if (cancelled) return;
        setSummary(data);
        setUsers(people);
        setWeight(String(data.window?.formulaWeightPercent ?? data.settings.formulaWeightPercent));
        setDefaultWeight(String(data.settings.formulaWeightPercent));
        setHours(String(data.settings.votingWindowHours));
        setMinutes(String(data.settings.bolaMurchaMinMinutes));
      } catch (error) {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : "Erro ao carregar a votação");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [matchId]);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    try {
      await task();
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro");
    } finally {
      setBusy(false);
    }
  }

  const published = summary?.window?.status === "published";
  const voted = summary?.voters.filter((voter) => voter.voted).length ?? 0;

  return (
    <section className="rounded-xl border border-border/50 p-4 space-y-4">
      <div>
        <h2 className="text-sm font-bold">Votação e nota final</h2>
        <p className="text-xs text-muted-foreground mt-1">
          A janela abre ao encerrar o jogo. A nota final mistura a fórmula da
          súmula com a média dos votos. O padrão é 50/50. Publicar congela
          craque, top 3, top 5 e bola murcha.
        </p>
      </div>

      <p className="text-sm">
        Janela:{" "}
        <strong>
          {summary?.window ? STATUS_LABEL[summary.window.status] ?? summary.window.status : "ainda não aberta"}
        </strong>
        {summary?.window ? ` · fecha ${new Date(summary.window.closesAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : ""}
        {summary ? ` · ${voted}/${summary.voters.length} votantes` : ""}
      </p>

      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy || published || !summary?.window}
          onClick={() =>
            run(async () => {
              await apiPut(`/api/admin/matches/${matchId}/voting/weight`, {
                formulaWeightPercent: Number(weight),
              });
              toast.success("Peso salvo");
            })
          }
        >
          Salvar peso {weight}% fórmula
        </Button>
        <Button
          size="sm"
          disabled={busy || published || !summary?.window}
          onClick={() =>
            run(async () => {
              await apiPost(`/api/admin/matches/${matchId}/voting/blend`);
              toast.success("Nota final aplicada. Ajuste antes de publicar, se quiser.");
            })
          }
        >
          Aplicar média
        </Button>
        <Button
          size="sm"
          disabled={busy || published || !summary?.window}
          onClick={() =>
            run(async () => {
              await apiPost(`/api/admin/matches/${matchId}/voting/publish`);
              toast.success("Premiações publicadas");
            })
          }
        >
          Publicar
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || published || summary?.window?.status !== "open"}
          onClick={() =>
            run(async () => {
              await apiPost(`/api/admin/matches/${matchId}/voting/close`);
              toast.success("Votação fechada");
            })
          }
        >
          Fechar
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy || published || !summary?.window}
          onClick={() =>
            run(async () => {
              await apiPost(`/api/admin/matches/${matchId}/voting/reopen`, {});
              toast.success("Votação reaberta");
            })
          }
        >
          Reabrir
        </Button>
      </div>

      <label className="block max-w-xs space-y-1">
        <span className="text-xs text-muted-foreground">
          Peso da fórmula nesta partida (0 a 100). O resto é a média dos votos.
        </span>
        <Input
          type="number"
          min={0}
          max={100}
          value={weight}
          onChange={(event) => setWeight(event.target.value)}
        />
      </label>

      {summary && summary.players.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="text-left py-1">Jogador</th>
                <th className="text-right">Fórmula</th>
                <th className="text-right">Votos</th>
                <th className="text-right">Sugerida</th>
                <th className="text-right">Nota</th>
              </tr>
            </thead>
            <tbody>
              {summary.players.map((player) => (
                <tr key={player.playerId} className="border-t border-border/40">
                  <td className="py-1.5">{player.nickname}</td>
                  <td className="text-right tabular-nums">{player.calculatedRating?.toFixed(1) ?? "—"}</td>
                  <td className="text-right tabular-nums">
                    {player.voteAverage?.toFixed(1) ?? "—"}
                    <span className="text-[10px] text-muted-foreground"> ({player.voteCount})</span>
                  </td>
                  <td className="text-right tabular-nums">{player.suggested?.toFixed(1) ?? "—"}</td>
                  <td className="text-right tabular-nums font-semibold">{player.rating?.toFixed(1) ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Quem atuou aparece aqui depois da escalação. Gere as notas da súmula antes de publicar.
        </p>
      )}

      {summary && summary.awards.length > 0 ? (
        <ul className="text-sm space-y-1">
          {summary.awards
            .filter((award) => award.kind === "craque" || award.kind === "bola_murcha" || award.kind === "top3")
            .map((award) => (
              <li key={award.id}>
                {AWARD_LABEL[award.kind] ?? award.kind}
                {award.kind === "top3" ? ` #${award.rank}` : ""}: {award.nickname} ({award.rating.toFixed(1)})
              </li>
            ))}
        </ul>
      ) : null}

      <div className="border-t border-border/40 pt-3 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          Votantes da temporada
        </h3>
        <ul className="text-sm space-y-1">
          {summary?.voters.length ? (
            summary.voters.map((voter) => (
              <li key={voter.id} className="flex items-center gap-2">
                <span className="flex-1">
                  {voter.label}
                  {voter.voted ? " · votou" : ""}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await apiDelete(`/api/admin/voters/${voter.id}`);
                      toast.success("Votante removido");
                    })
                  }
                >
                  Remover
                </Button>
              </li>
            ))
          ) : (
            <li className="text-muted-foreground">Ninguém na lista ainda.</li>
          )}
        </ul>
        <div className="flex flex-wrap gap-2 items-end">
          <label className="space-y-1">
            <Label className="text-xs">Conta</Label>
            <select
              className="h-9 rounded-lg border border-input bg-transparent px-2 text-sm"
              value={userId}
              onChange={(event) => setUserId(event.target.value)}
            >
              <option value="">Selecione</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.displayName || user.email}
                </option>
              ))}
            </select>
          </label>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !userId}
            onClick={() =>
              run(async () => {
                await apiPost(`/api/admin/seasons/${seasonId}/voters`, { userId });
                setUserId("");
                toast.success("Votante incluído");
              })
            }
          >
            Incluir votante
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">
          A pessoa precisa ter conta para entrar em /capitao/partida/{matchId}/notas.
        </p>
      </div>

      <form
        className="grid gap-3 sm:grid-cols-3 border-t border-border/40 pt-3"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            await apiPut("/api/admin/rating-settings", {
              votingWindowHours: Number(hours),
              formulaWeightPercent: Number(defaultWeight),
              bolaMurchaMinMinutes: Number(minutes),
            });
            toast.success("Regras salvas. Valem para as próximas janelas.");
          });
        }}
      >
        <label className="space-y-1">
          <span className="text-xs text-muted-foreground">Janela (horas)</span>
          <Input type="number" min={1} max={336} value={hours} onChange={(event) => setHours(event.target.value)} />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-muted-foreground">Peso padrão da fórmula</span>
          <Input type="number" min={0} max={100} value={defaultWeight} onChange={(event) => setDefaultWeight(event.target.value)} />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-muted-foreground">Minutos da bola murcha</span>
          <Input type="number" min={0} max={120} value={minutes} onChange={(event) => setMinutes(event.target.value)} />
        </label>
        <Button type="submit" size="sm" variant="outline" disabled={busy}>
          Salvar regras
        </Button>
      </form>
    </section>
  );
}
