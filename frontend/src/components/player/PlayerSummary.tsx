"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { formatMatchWhen } from "@/lib/format-date";

type Summary = {
  nextMatch: {
    id: string;
    round: number;
    date: string;
    hasKickoffTime: boolean;
    venue: string;
    home: string;
    away: string;
  } | null;
  discipline: { label: string; suspended: boolean };
  fee: { monthLabel: string; status: string } | null;
  community: { monthLabel: string; position: number | null; points: number };
};

const FEE: Record<string, string> = {
  paid: "Paga",
  pending: "Pendente",
  overdue: "Atrasada",
  waived: "Isenta",
  none: "Ainda sem cobrança",
};

export function PlayerSummary() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<Summary>("/api/player/summary")
      .then(setSummary)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Não foi possível abrir o resumo."));
  }, []);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!summary) return <p className="text-sm text-muted-foreground">Carregando o resumo…</p>;

  return (
    <div className="space-y-3">
      <article className="rounded-2xl border border-border/60 bg-card p-4">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">Próximo jogo</p>
        {summary.nextMatch ? (
          <Link href={`/partida/${summary.nextMatch.id}`} className="mt-2 block">
            <p className="text-lg font-black">
              {summary.nextMatch.home} x {summary.nextMatch.away}
            </p>
            <p className="text-sm text-muted-foreground">
              Rodada {summary.nextMatch.round} ·{" "}
              {formatMatchWhen(
                summary.nextMatch.date,
                { weekday: "short", day: "2-digit", month: "short" },
                summary.nextMatch.hasKickoffTime,
              )}
            </p>
            {summary.nextMatch.venue ? <p className="text-sm text-muted-foreground">{summary.nextMatch.venue}</p> : null}
          </Link>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">Nenhum jogo marcado para o seu time.</p>
        )}
      </article>

      <article className={`rounded-2xl border p-4 ${summary.discipline.suspended ? "border-orange-500/50 bg-orange-500/10" : "border-border/60 bg-card"}`}>
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">Cartões</p>
        <p className="mt-2 text-lg font-black">{summary.discipline.label}</p>
      </article>

      {summary.fee ? (
        <article className="rounded-2xl border border-border/60 bg-card p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
            Mensalidade · {summary.fee.monthLabel}
          </p>
          <p className="mt-2 text-lg font-black">{FEE[summary.fee.status] ?? summary.fee.status}</p>
        </article>
      ) : null}

      <article className="rounded-2xl border border-border/60 bg-card p-4">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
          Comunidade · {summary.community.monthLabel}
        </p>
        <p className="mt-2 text-lg font-black">
          {summary.community.position ? `${summary.community.position}º lugar` : "Sem posição ainda"}
        </p>
        <p className="text-sm text-muted-foreground">{summary.community.points} pts</p>
      </article>
    </div>
  );
}
