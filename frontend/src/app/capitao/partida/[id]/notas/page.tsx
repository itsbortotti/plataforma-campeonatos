import Link from "next/link";
import { notFound } from "next/navigation";
import { apiGet } from "@/lib/api-server";
import { formatMatchWhen } from "@/lib/format-date";
import { NotasClient, type BallotPlayer } from "./NotasClient";

type Ballot = {
  match: {
    id: string;
    round: number;
    date: string;
    hasKickoffTime: boolean;
    home: string;
    away: string;
  };
  canVote: boolean;
  reason: string | null;
  players: BallotPlayer[];
};

export default async function NotasPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  let ballot: Ballot;
  try {
    ballot = await apiGet<Ballot>(`/api/captain/matches/${id}/votes`);
  } catch {
    notFound();
  }

  return (
    <div className="space-y-4">
      <Link href="/capitao/notas" className="text-xs text-muted-foreground hover:text-foreground">
        ← Todas as notas
      </Link>
      <div>
        <h1 className="text-xl font-black">
          Rodada {ballot.match.round} · {ballot.match.home} x {ballot.match.away}
        </h1>
        <p className="text-sm text-muted-foreground">
          {formatMatchWhen(
            ballot.match.date,
            { day: "2-digit", month: "long" },
            ballot.match.hasKickoffTime,
          )}
          {" · "}nota de 3,0 a 10,0 para cada jogador que atuou.
        </p>
      </div>
      <NotasClient
        matchId={id}
        canVote={ballot.canVote}
        reason={ballot.reason}
        players={ballot.players}
      />
    </div>
  );
}
