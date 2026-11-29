"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { apiGet, apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";

type Arrival = "on_time" | "late" | null;
type Attendance = "presence" | "no_show" | null;

type PlayerMark = {
  playerId: string;
  name: string;
  nickname: string;
  teamName: string;
  arrival: Arrival;
  helpPoints: number | null;
  attendance: Attendance;
  referral?: boolean;
  council?: boolean;
};

type Context = {
  match: { id: string; label: string; monthClosed: boolean };
  settings: {
    onTimePoints: number;
    presencePoints: number;
    helpChoices: number[];
    referralPoints: number;
    councilBonusPoints: number;
  };
  players: PlayerMark[];
};

type Draft = {
  onTime: boolean;
  presence: boolean;
  help: boolean;
  referral: boolean;
  council: boolean;
  arrival: Arrival;
  attendance: Attendance;
};

function signed(points: number) {
  return points > 0 ? `+${points}` : String(points);
}

function Toggle({
  on,
  label,
  points,
  disabled,
  onClick,
}: {
  on: boolean;
  label: string;
  points: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-14 rounded-2xl border px-3 py-2 text-left text-sm font-semibold transition-colors disabled:opacity-40 ${
        on
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card hover:bg-muted"
      }`}
    >
      <span className="block">{label}</span>
      <span className={`block text-xs font-bold ${on ? "text-primary-foreground/80" : "text-muted-foreground"}`}>
        {points}
      </span>
    </button>
  );
}

export function RoundLaunch({ matchId }: { matchId: string }) {
  const [context, setContext] = useState<Context | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setContext(null);
    setError(null);
    apiGet<Context>(`/api/admin/community/matches/${matchId}`)
      .then((data) => {
        if (cancelled) return;
        setContext(data);
        const next: Record<string, Draft> = {};
        const org = data.settings.helpChoices[0] ?? 0;
        for (const player of data.players) {
          next[player.playerId] = {
            onTime: player.arrival === "on_time",
            presence: player.attendance === "presence",
            help: (player.helpPoints ?? 0) > 0,
            referral: Boolean(player.referral),
            council: Boolean(player.council),
            arrival: player.arrival,
            attendance: player.attendance,
          };
        }
        void org;
        setDrafts(next);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Não foi possível carregar o jogo.");
      });
    return () => {
      cancelled = true;
    };
  }, [matchId]);

  function flip(playerId: string, key: keyof Pick<Draft, "onTime" | "presence" | "help" | "referral" | "council">) {
    setDrafts((current) => {
      const draft = current[playerId];
      if (!draft) return current;
      return { ...current, [playerId]: { ...draft, [key]: !draft[key] } };
    });
  }

  async function save() {
    if (!context) return;
    const orgPoints = context.settings.helpChoices[0] ?? 0;
    setBusy(true);
    try {
      const saved = await apiPost<Context>(`/api/admin/community/matches/${matchId}/marks`, {
        marks: context.players.map((player) => {
          const draft = drafts[player.playerId];
          return {
            playerId: player.playerId,
            arrival: draft?.onTime ? "on_time" : draft?.arrival === "late" ? "late" : "none",
            attendance: draft?.presence ? "presence" : draft?.attendance === "no_show" ? "no_show" : "none",
            helpPoints: draft?.help ? orgPoints : 0,
            referral: Boolean(draft?.referral),
            council: Boolean(draft?.council),
          };
        }),
      });
      setContext(saved);
      toast.success("Pontos do jogo salvos.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!context) return <p className="text-sm text-muted-foreground">Carregando jogadores…</p>;

  const orgPoints = context.settings.helpChoices[0] ?? 0;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Marque cada critério e salve o jogo de uma vez. Pagar em dia e votar nas notas
        continuam automáticos e não aparecem aqui.
      </p>
      {context.match.monthClosed ? (
        <p className="text-sm text-destructive">Este mês da Comunidade já foi fechado.</p>
      ) : null}
      <ul className="space-y-3">
        {context.players.map((player) => {
          const draft = drafts[player.playerId];
          if (!draft) return null;
          return (
            <li key={player.playerId} className="rounded-2xl border border-border/60 bg-card p-4">
              <p className="font-semibold">{player.nickname}</p>
              <p className="text-xs text-muted-foreground">
                {player.name}
                {player.teamName ? ` · ${player.teamName}` : ""}
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                <Toggle
                  on={draft.onTime}
                  label="Chegou no horário"
                  points={signed(context.settings.onTimePoints)}
                  onClick={() => flip(player.playerId, "onTime")}
                />
                <Toggle
                  on={draft.presence}
                  label="Presença"
                  points={signed(context.settings.presencePoints)}
                  onClick={() => flip(player.playerId, "presence")}
                />
                <Toggle
                  on={draft.help}
                  label="Organização"
                  points={orgPoints ? signed(orgPoints) : "—"}
                  disabled={!orgPoints}
                  onClick={() => flip(player.playerId, "help")}
                />
                <Toggle
                  on={draft.referral}
                  label="Indicação"
                  points={signed(context.settings.referralPoints)}
                  onClick={() => flip(player.playerId, "referral")}
                />
                <Toggle
                  on={draft.council}
                  label="Bônus do conselho"
                  points={signed(context.settings.councilBonusPoints)}
                  onClick={() => flip(player.playerId, "council")}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {context.players.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum jogador neste jogo.</p>
      ) : (
        <Button type="button" disabled={busy || context.match.monthClosed} onClick={() => void save()}>
          {busy ? "Salvando…" : "Salvar jogo"}
        </Button>
      )}
    </div>
  );
}
