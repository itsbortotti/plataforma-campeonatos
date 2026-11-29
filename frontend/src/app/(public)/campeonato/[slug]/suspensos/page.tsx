import Link from "next/link";
import { apiGet } from "@/lib/api-server";
import { getCompetitionBySlug, getCurrentSeason } from "@/lib/queries";
import { CompetitionMenu } from "@/components/CompetitionMenu";
import { pageMetadata } from "@/lib/seo";

type Row = {
  playerId: string;
  nickname: string;
  name: string;
  teamName: string | null;
  yellowCards: number;
  redCards: number;
  suspended: boolean;
  gamesRemaining: number;
};

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const competition = await getCompetitionBySlug(slug);
  const name = competition?.name ?? "Campeonato";
  return pageMetadata({
    title: `Suspensos e cartões · ${name}`,
    description: `Quem está suspenso no próximo jogo e a contagem de cartões de ${name}.`,
    path: `/campeonato/${slug}/suspensos`,
  });
}

export default async function SuspensosPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const season = await getCurrentSeason(null, { competitionSlug: slug });
  if (!season) return <p className="px-4 py-10">Nenhuma temporada ativa.</p>;

  let rows: Row[] = [];
  let limit = 3;
  try {
    const board = await apiGet<{ yellowCardLimit: number; rows: Row[] }>(
      `/api/seasons/${season.id}/discipline-public`,
    );
    rows = board.rows;
    limit = board.yellowCardLimit;
  } catch {
    rows = [];
  }
  const suspended = rows.filter((row) => row.suspended);
  const cards = rows.filter((row) => row.yellowCards > 0 || row.redCards > 0);

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:py-10">
      <CompetitionMenu slug={slug} current="suspensos" />
      <div>
        <h1 className="text-2xl font-black tracking-tight sm:text-3xl">Suspensos e cartões</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {season.name} · suspensão automática com {limit} amarelos
        </p>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
          Suspensos no próximo jogo
        </h2>
        {suspended.length === 0 ? (
          <p className="rounded-2xl border border-border/50 px-4 py-6 text-sm text-muted-foreground">
            Ninguém suspenso no próximo jogo.
          </p>
        ) : (
          <ul className="space-y-2">
            {suspended.map((row) => (
              <li key={row.playerId} className="rounded-2xl border border-orange-500/40 bg-orange-500/10 px-4 py-3">
                <Link href={`/jogador/${row.playerId}`} className="font-black">{row.nickname}</Link>
                <p className="text-sm text-muted-foreground">
                  {row.teamName ?? "Sem time"} · {row.gamesRemaining} jogo{row.gamesRemaining === 1 ? "" : "s"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">Cartões</h2>
        {cards.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum cartão nesta temporada.</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-border/50">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left">
                <tr>
                  <th className="px-3 py-2 font-medium">Jogador</th>
                  <th className="px-3 py-2 font-medium">Time</th>
                  <th className="px-3 py-2 font-medium">Amarelos</th>
                  <th className="px-3 py-2 font-medium">Vermelhos</th>
                </tr>
              </thead>
              <tbody>
                {cards.map((row) => (
                  <tr key={row.playerId} className="border-t border-border/40">
                    <td className="px-3 py-2">
                      <Link href={`/jogador/${row.playerId}`} className="font-semibold">{row.nickname}</Link>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{row.teamName ?? "—"}</td>
                    <td className="px-3 py-2 tabular-nums">{row.yellowCards} de {limit}</td>
                    <td className="px-3 py-2 tabular-nums">{row.redCards}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
