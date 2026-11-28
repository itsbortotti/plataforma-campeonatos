import Link from "next/link";
import { apiGet } from "@/lib/api-server";
import { formatMatchWhen } from "@/lib/format-date";

type Row = {
  id: string;
  round: number;
  date: string;
  hasKickoffTime: boolean;
  home: string;
  away: string;
  status: string;
};

const LABEL: Record<string, string> = {
  open: "Aberta",
  closed: "Fechada",
  published: "Publicada",
};

export default async function CaptainNotasPage() {
  let matches: Row[] = [];
  try {
    matches = await apiGet<Row[]>("/api/captain/voting");
  } catch {
    matches = [];
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-black">Notas das partidas</h1>
        <p className="text-sm text-muted-foreground">
          Dê uma nota de 3,0 a 10,0 para quem atuou, enquanto a janela estiver aberta.
        </p>
      </div>
      {matches.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhuma partida encerrada na sua lista de votação.
        </p>
      ) : (
        <ul className="divide-y divide-border/40 rounded-xl border border-border/50">
          {matches.map((match) => (
            <li key={match.id}>
              <Link
                href={`/capitao/partida/${match.id}/notas`}
                className="flex items-center gap-3 px-4 py-3 hover:bg-accent/40"
              >
                <span className="flex-1 text-sm font-medium">
                  Rodada {match.round} · {match.home} x {match.away}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {formatMatchWhen(
                      match.date,
                      { day: "2-digit", month: "short" },
                      match.hasKickoffTime,
                    )}
                  </span>
                </span>
                <span className="text-xs text-muted-foreground">
                  {LABEL[match.status] ?? match.status}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
