import Link from "next/link";
import { TeamBadge } from "@/components/TeamBadge";
import { formatMatchWhen } from "@/lib/format-date";
import type { MatchWithTeams, StandingsEntry } from "@/lib/queries";

export function HomeSpotlight({
  match,
  standings,
  competitionSlug,
}: {
  match: MatchWithTeams | null;
  standings: StandingsEntry[];
  competitionSlug: string | null;
}) {
  if (!match && standings.length === 0) return null;
  const table = standings.slice(0, 6);
  return (
    <section className="mx-auto max-w-6xl px-4 py-6 sm:px-5">
      <div className="grid gap-4 md:grid-cols-2">
        {match ? (
          <Link
            href={`/partida/${match.id}`}
            className="rounded-2xl border border-border/60 bg-card p-4"
          >
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Próximo jogo · Rodada {match.round}
            </p>
            <div className="mt-4 flex items-center justify-between gap-3">
              <div className="flex min-w-0 flex-1 flex-col items-center gap-2">
                <TeamBadge
                  name={match.homeTeam.name}
                  shortName={match.homeTeam.shortName}
                  primaryColor={match.homeTeam.primaryColor}
                  logoUrl={match.homeTeam.logoUrl}
                  size="lg"
                />
                <span className="truncate text-sm font-black">{match.homeTeam.shortName}</span>
              </div>
              <div className="text-center">
                <p className="text-xs font-bold uppercase text-muted-foreground">
                  {formatMatchWhen(match.date, { day: "2-digit", month: "short" }, Boolean(match.hasKickoffTime))}
                </p>
                <p className="mt-1 text-2xl font-black text-muted-foreground/40">VS</p>
              </div>
              <div className="flex min-w-0 flex-1 flex-col items-center gap-2">
                <TeamBadge
                  name={match.awayTeam.name}
                  shortName={match.awayTeam.shortName}
                  primaryColor={match.awayTeam.primaryColor}
                  logoUrl={match.awayTeam.logoUrl}
                  size="lg"
                />
                <span className="truncate text-sm font-black">{match.awayTeam.shortName}</span>
              </div>
            </div>
          </Link>
        ) : null}
        {table.length > 0 ? (
          <div className="rounded-2xl border border-border/60 bg-card p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                Tabela
              </p>
              {competitionSlug ? (
                <Link href={`/campeonato/${competitionSlug}/classificacao`} className="text-xs font-bold text-cta">
                  Ver completa
                </Link>
              ) : null}
            </div>
            <ol className="space-y-2">
              {table.map((row, index) => (
                <li key={row.teamId} className="flex items-center gap-2 text-sm">
                  <span className="w-5 text-center font-black tabular-nums text-muted-foreground">{index + 1}</span>
                  <TeamBadge
                    name={row.team.name}
                    shortName={row.team.shortName}
                    primaryColor={row.team.primaryColor}
                    logoUrl={row.team.logoUrl}
                    size="sm"
                  />
                  <span className="min-w-0 flex-1 truncate font-semibold">{row.team.shortName}</span>
                  <span className="font-black tabular-nums">{row.points}</span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </div>
    </section>
  );
}
