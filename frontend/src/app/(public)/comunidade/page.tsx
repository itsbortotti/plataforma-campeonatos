import Link from "next/link";
import Image from "next/image";
import { apiGet } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { LEAGUE_LOGO_ALT, LEAGUE_LOGO_SRC } from "@/lib/brand";
import { pageMetadata } from "@/lib/seo";
import { ReferralForm } from "@/components/community/ReferralForm";
import { CommunityRulesTable } from "@/components/community/CommunityRulesTable";

export const dynamic = "force-dynamic";

export const metadata = pageMetadata({
  title: "Comunidade SFL",
  description:
    "Ranking mensal da Comunidade SFL. O primeiro lugar ganha a mensalidade do mês seguinte.",
  path: "/comunidade",
});

type HistoryItem = {
  month: string;
  monthLabel: string;
  closed: boolean;
  provisional: boolean;
  championPlayerId: string | null;
  championName: string | null;
  championNickname: string | null;
  championPoints: number | null;
  prizeMonth: string | null;
  waived: boolean;
  prizeNote: string | null;
};

type Board = {
  month: string;
  monthLabel: string;
  isCurrent: boolean;
  closed: boolean;
  champion: HistoryItem | null;
  ranking: Array<{
    position: number;
    playerId: string;
    name: string;
    nickname: string;
    teamName: string | null;
    points: number;
    tieBreakPoints: number;
  }>;
  history: HistoryItem[];
  tieBreakRule: string;
  rules: Array<{ id: string; label: string; pointsLabel: string; detail: string }>;
};

const PODIUM = [
  "border-amber-400/80 bg-amber-400/10",
  "border-zinc-400/70 bg-zinc-400/10",
  "border-orange-700/50 bg-orange-700/10",
];

function signed(points: number) {
  return points > 0 ? `+${points}` : String(points);
}

export default async function ComunidadePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const { month } = await searchParams;
  const query =
    month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? `?month=${month}` : "";

  let board: Board | null = null;
  let error: string | null = null;
  try {
    board = await apiGet<Board>(`/api/community/ranking${query}`);
  } catch (err) {
    error = err instanceof ApiError ? err.message : "Não foi possível carregar o ranking.";
  }

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-5 py-8 sm:py-12 space-y-10">
      <header className="flex items-start gap-4 max-w-3xl">
        <Image
          src={LEAGUE_LOGO_SRC}
          alt={LEAGUE_LOGO_ALT}
          width={72}
          height={72}
          className="rounded-full ring-1 ring-border"
          priority
        />
        <div className="space-y-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">
            Ranking mensal
          </p>
          <h1 className="text-4xl sm:text-5xl font-black tracking-tight">Comunidade SFL</h1>
          <p className="text-muted-foreground text-base leading-relaxed">
            O ranking zera no dia 1º de cada mês, no horário de Brasília. Quem termina
            em primeiro ganha a mensalidade do mês seguinte.
          </p>
        </div>
      </header>

      {error || !board ? (
        <p className="text-sm text-destructive">{error ?? "Sem dados."}</p>
      ) : (
        <BoardView board={board} />
      )}
    </div>
  );
}

function BoardView({ board }: { board: Board }) {
  const top = board.ranking.slice(0, 3);
  const months = [
    { month: board.month, monthLabel: board.monthLabel, current: true },
    ...board.history
      .filter((item) => item.month !== board.month)
      .map((item) => ({
        month: item.month,
        monthLabel: item.monthLabel,
        current: false,
      })),
  ];

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {!board.isCurrent ? (
          <Link
            href="/comunidade"
            className="rounded-full px-3 py-1.5 text-sm border border-border text-muted-foreground hover:text-foreground"
          >
            Mês atual
          </Link>
        ) : null}
        {months.map((item) => (
          <Link
            key={item.month}
            href={item.current && board.isCurrent ? "/comunidade" : `/comunidade?month=${item.month}`}
            className={`rounded-full px-3 py-1.5 text-sm border ${
              item.month === board.month
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {item.monthLabel}
          </Link>
        ))}
      </div>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl font-black tracking-tight">{board.monthLabel}</h2>
            <p className="text-sm text-muted-foreground">
              {board.closed
                ? "Mês fechado."
                : board.isCurrent
                  ? "Mês em andamento."
                  : "Mês ainda em aberto."}
            </p>
          </div>
        </div>

        {board.champion?.championName ? (
          <div className="rounded-2xl border border-border/60 bg-card/70 p-5">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              {board.closed ? "Campeão" : "Líder provisório"}
            </p>
            <p className="mt-1 text-xl font-black">
              {board.champion.championNickname || board.champion.championName}
              <span className="ml-2 text-base font-semibold text-muted-foreground">
                {board.champion.championPoints} pts
              </span>
            </p>
            {board.closed && board.champion.prizeNote ? (
              <p className="mt-2 text-sm text-muted-foreground">{board.champion.prizeNote}</p>
            ) : null}
          </div>
        ) : null}

        {top.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-3">
            {top.map((player) => (
              <Link
                key={player.playerId}
                href={`/jogador/${player.playerId}`}
                className={`rounded-2xl border p-5 ${PODIUM[player.position - 1] ?? ""}`}
              >
                <p className="text-3xl font-black">{player.position}º</p>
                <p className="mt-2 text-lg font-bold">{player.nickname}</p>
                <p className="text-sm text-muted-foreground">{player.name}</p>
                <p className="mt-3 text-2xl font-black tabular-nums">{signed(player.points)}</p>
                <p className="text-xs text-muted-foreground">
                  Pontualidade e presença: {signed(player.tieBreakPoints)}
                </p>
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Ninguém pontuou neste mês ainda.</p>
        )}

        {board.ranking.length > 0 ? (
          <div className="overflow-x-auto rounded-2xl border border-border/50">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left">
                <tr>
                  <th className="px-3 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">Jogador</th>
                  <th className="px-3 py-2 font-medium">Pontos</th>
                  <th className="px-3 py-2 font-medium">Pontualidade e presença</th>
                </tr>
              </thead>
              <tbody>
                {board.ranking.map((player) => (
                  <tr key={player.playerId} className="border-t border-border/40">
                    <td className="px-3 py-2 tabular-nums">{player.position}</td>
                    <td className="px-3 py-2">
                      <Link href={`/jogador/${player.playerId}`} className="font-medium hover:underline">
                        {player.nickname}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {player.name}
                        {player.teamName ? ` · ${player.teamName}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-semibold tabular-nums">{signed(player.points)}</td>
                    <td className="px-3 py-2 tabular-nums text-muted-foreground">
                      {signed(player.tieBreakPoints)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-black tracking-tight">Meses anteriores</h2>
        {board.history.filter((item) => item.month < board.month).length === 0 ? (
          <p className="text-sm text-muted-foreground">Ainda não há meses anteriores.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {board.history
              .filter((item) => item.month < board.month)
              .map((item) => (
              <li key={item.month} className="rounded-2xl border border-border/50 p-4">
                <Link href={`/comunidade?month=${item.month}`} className="font-semibold hover:underline">
                  {item.monthLabel}
                </Link>
                <p className="mt-1 text-sm text-muted-foreground">
                  {item.championName
                    ? `${item.closed ? "Campeão" : "Líder provisório"}: ${item.championNickname || item.championName} (${item.championPoints} pts)`
                    : "Sem pontuação"}
                </p>
                {item.closed && item.prizeNote ? (
                  <p className="mt-1 text-xs text-muted-foreground">{item.prizeNote}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-black tracking-tight">Como funciona</h2>
        <p className="text-sm leading-relaxed rounded-2xl border border-border/60 bg-muted/30 p-4">
          {board.tieBreakRule} Pagar em dia e votar nas notas entram sozinhos.
        </p>
        <CommunityRulesTable rules={board.rules} />
      </section>

      <section className="space-y-3 rounded-2xl border border-border/50 p-5">
        <h2 className="text-xl font-black tracking-tight">Indicar um jogador</h2>
        <p className="text-sm text-muted-foreground">
          Vale pontos quando o admin aprovar, e só depois que a pessoa indicada jogar.
        </p>
        <ReferralForm />
      </section>
    </>
  );
}
