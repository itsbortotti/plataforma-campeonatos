"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MarksEditor } from "@/components/community/MarksEditor";
import { MonthTaskLaunch } from "@/components/community/MonthTaskLaunch";
import { RoundLaunch } from "@/components/community/RoundLaunch";
import { TaskMarks } from "@/components/community/TaskMarks";
import { CommunityRulesTable } from "@/components/community/CommunityRulesTable";

type HistoryItem = {
  month: string;
  monthLabel: string;
  closed: boolean;
  provisional: boolean;
  championName: string | null;
  championNickname: string | null;
  championPoints: number | null;
  prizeNote: string | null;
  waived: boolean;
};

type Settings = {
  onTimePoints: number;
  latePoints: number;
  paidOnTimePoints: number;
  ratingVotePoints: number;
  ratingVoteDeadlineHours: number;
  referralPoints: number;
  helpLowPoints: number;
  helpHighPoints: number;
  helpCapPerMatch: number;
  presencePoints: number;
  noShowPoints: number;
  councilBonusPoints: number;
  updatedAt: string;
};

type PlayerOption = { id: string; name: string; nickname: string };

export type CommunityOverview = {
  month: string;
  monthLabel: string;
  isCurrent: boolean;
  closed: boolean;
  tieBreakRule: string;
  champion: HistoryItem | null;
  ranking: Array<{
    position: number;
    playerId: string;
    nickname: string;
    name: string;
    teamName: string | null;
    points: number;
    tieBreakPoints: number;
  }>;
  history: HistoryItem[];
  settings: Settings;
  referrals: Array<{
    id: string;
    status: "pending" | "approved" | "rejected";
    referredName: string;
    note: string | null;
    createdAt: string;
    referrer: PlayerOption;
    referred: PlayerOption | null;
    hasPlayed: boolean;
  }>;
  matches: Array<{ id: string; label: string; date: string }>;
  players: PlayerOption[];
  rules: Array<{ id: string; label: string; pointsLabel: string; detail: string }>;
  tasks: Array<{
    id: string;
    code: string;
    name: string;
    points: number;
    active: boolean;
    sortOrder: number;
    requiresNote: boolean;
    scope: "match" | "month";
    detail: string;
  }>;
};

type Statement = {
  player: PlayerOption;
  month: string | null;
  total: number;
  entries: Array<{
    id: string;
    kindLabel: string;
    points: number;
    automatic: boolean;
    note: string | null;
    occurredAt: string;
    reversedAt: string | null;
    createdBy: string;
    matchLabel: string | null;
  }>;
};

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm";

const SETTING_FIELDS: Array<{ key: Exclude<keyof Settings, "updatedAt">; label: string }> = [
  { key: "onTimePoints", label: "Chegar na hora" },
  { key: "latePoints", label: "Atrasar" },
  { key: "paidOnTimePoints", label: "Pagar em dia" },
  { key: "ratingVotePoints", label: "Votar nas notas" },
  { key: "ratingVoteDeadlineHours", label: "Prazo do voto (horas)" },
  { key: "referralPoints", label: "Indicar jogador" },
  { key: "helpLowPoints", label: "Ajuda (menor)" },
  { key: "helpHighPoints", label: "Ajuda (maior)" },
  { key: "helpCapPerMatch", label: "Teto de ajuda por jogo" },
  { key: "presencePoints", label: "Presença" },
  { key: "noShowPoints", label: "Falta sem avisar" },
  { key: "councilBonusPoints", label: "Bônus do conselho" },
];

function signed(points: number) {
  return points > 0 ? `+${points}` : String(points);
}

function when(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

export function CommunityPanel({ data }: { data: CommunityOverview }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [matchId, setMatchId] = useState(data.matches[0]?.id ?? "");
  const [settings, setSettings] = useState(data.settings);
  const [bonusPlayer, setBonusPlayer] = useState(data.players[0]?.id ?? "");
  const [bonusNote, setBonusNote] = useState("");
  const [referrerId, setReferrerId] = useState(data.players[0]?.id ?? "");
  const [referredName, setReferredName] = useState("");
  const [referredId, setReferredId] = useState("");
  const [statementPlayer, setStatementPlayer] = useState(data.players[0]?.id ?? "");
  const [statementMonth, setStatementMonth] = useState(data.month);
  const [statement, setStatement] = useState<Statement | null>(null);
  const [linkFor, setLinkFor] = useState<Record<string, string>>({});
  const [taskRevision, setTaskRevision] = useState(0);

  useEffect(() => {
    setSettings(data.settings);
  }, [data.settings]);

  function reload() {
    router.refresh();
  }

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key);
    try {
      await action();
      reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível concluir.");
    } finally {
      setBusy(null);
    }
  }

  const leader = data.ranking[0];

  return (
    <Tabs defaultValue="lancamentos">
      <TabsList className="flex h-auto w-full flex-wrap justify-start">
        <TabsTrigger value="ranking">Ranking</TabsTrigger>
        <TabsTrigger value="lancamentos">Lançamentos</TabsTrigger>
        <TabsTrigger value="indicacoes">Indicações</TabsTrigger>
        <TabsTrigger value="valores">Valores</TabsTrigger>
        <TabsTrigger value="extrato">Extrato</TabsTrigger>
      </TabsList>

      <TabsContent value="ranking" className="space-y-4 pt-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="community-month">Mês</Label>
            <Input
              id="community-month"
              type="month"
              value={data.month}
              onChange={(event) => {
                router.push(`/admin/comunidade?month=${event.target.value}`);
              }}
            />
          </div>
          <p className="text-sm text-muted-foreground pb-1 capitalize">{data.monthLabel}</p>
        </div>
        <p className="text-sm rounded-xl border border-border/60 bg-muted/30 p-3">{data.tieBreakRule}</p>
        {data.closed && data.champion ? (
          <p className="text-sm">
            Campeão: <strong>{data.champion.championNickname || data.champion.championName}</strong>
            {" · "}
            {data.champion.prizeNote}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            {leader
              ? `Líder provisório: ${leader.nickname} com ${signed(leader.points)}.`
              : "Ninguém pontuou neste mês."}
          </p>
        )}
        <div className="overflow-x-auto rounded-xl border border-border/50">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Jogador</th>
                <th className="px-3 py-2">Pontos</th>
                <th className="px-3 py-2">Desempate</th>
              </tr>
            </thead>
            <tbody>
              {data.ranking.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-4 text-muted-foreground">
                    Sem lançamentos neste mês.
                  </td>
                </tr>
              ) : (
                data.ranking.map((player) => (
                  <tr key={player.playerId} className="border-t border-border/40">
                    <td className="px-3 py-2">{player.position}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium">{player.nickname}</div>
                      <div className="text-xs text-muted-foreground">
                        {player.name}
                        {player.teamName ? ` · ${player.teamName}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-semibold">{signed(player.points)}</td>
                    <td className="px-3 py-2 text-muted-foreground">{signed(player.tieBreakPoints)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Button
          type="button"
          disabled={busy === "close" || data.closed || !leader || leader.points <= 0}
          onClick={() => {
            if (
              !window.confirm(
                `Fechar ${data.monthLabel} com ${leader?.nickname ?? "o líder"} como campeão? A mensalidade do mês seguinte fica isenta se a cobrança já existir. Se não existir, só registramos o prêmio.`,
              )
            ) {
              return;
            }
            void run("close", async () => {
              await apiPost(`/api/admin/community/months/${data.month}/close`);
              toast.success("Mês fechado.");
            });
          }}
        >
          {data.closed ? "Mês fechado" : "Fechar o mês"}
        </Button>
        {data.history.some((item) => item.month < data.month) ? (
          <div className="space-y-2">
            <h3 className="font-semibold">Meses anteriores</h3>
            <ul className="text-sm space-y-1 text-muted-foreground">
              {data.history
              .filter((item) => item.month < data.month)
              .map((item) => (
                <li key={item.month}>
                  <button
                    type="button"
                    className="hover:text-foreground capitalize"
                    onClick={() => router.push(`/admin/comunidade?month=${item.month}`)}
                  >
                    {item.monthLabel}
                  </button>
                  {item.championName
                    ? ` · ${item.closed ? "campeão" : "líder"} ${item.championNickname || item.championName} (${item.championPoints})`
                    : " · sem pontuação"}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </TabsContent>

      <TabsContent value="lancamentos" className="space-y-6 pt-4">
        <CommunityRulesTable rules={data.rules} />
        <div className="space-y-2 max-w-lg">
          <Label htmlFor="community-match">Jogo</Label>
          <select
            id="community-match"
            className={selectClass}
            value={matchId}
            onChange={(event) => setMatchId(event.target.value)}
          >
            {data.matches.length === 0 ? <option value="">Nenhum jogo</option> : null}
            {data.matches.map((match) => (
              <option key={match.id} value={match.id}>
                {match.label}
              </option>
            ))}
          </select>
        </div>
        {matchId ? (
          <div className="space-y-3">
            <h3 className="font-semibold">Tarefas do jogo</h3>
            <TaskMarks key={`${matchId}-tasks-${taskRevision}`} matchId={matchId} mode="admin" />
          </div>
        ) : null}
        {matchId ? <RoundLaunch key={matchId} matchId={matchId} /> : null}
        {matchId ? (
          <details className="rounded-xl border border-border/60 p-4">
            <summary className="cursor-pointer text-sm font-semibold">
              Atraso e falta sem avisar
            </summary>
            <div className="pt-4">
              <MarksEditor key={`${matchId}-fine`} matchId={matchId} mode="admin" />
            </div>
          </details>
        ) : null}

        <form
          className="space-y-3 rounded-xl border border-border/50 p-4 max-w-xl"
          onSubmit={(event) => {
            event.preventDefault();
            void run("bonus", async () => {
              await apiPost("/api/admin/community/bonus", {
                playerId: bonusPlayer,
                note: bonusNote.trim() || null,
              });
              setBonusNote("");
              toast.success("Bônus do conselho lançado.");
            });
          }}
        >
          <h3 className="font-semibold">Bônus do conselho</h3>
          <select
            className={selectClass}
            value={bonusPlayer}
            onChange={(event) => setBonusPlayer(event.target.value)}
            aria-label="Jogador do bônus"
          >
            {data.players.map((player) => (
              <option key={player.id} value={player.id}>
                {player.nickname} · {player.name}
              </option>
            ))}
          </select>
          <Input
            value={bonusNote}
            onChange={(event) => setBonusNote(event.target.value)}
            placeholder="Motivo (opcional)"
          />
          <Button type="submit" disabled={busy === "bonus" || !bonusPlayer}>
            Lançar bônus
          </Button>
        </form>

        <MonthTaskLaunch
          tasks={data.tasks ?? []}
          players={data.players}
          month={data.month}
          onSaved={() => setTaskRevision((current) => current + 1)}
        />
      </TabsContent>

      <TabsContent value="indicacoes" className="space-y-6 pt-4">
        <form
          className="grid gap-3 max-w-xl"
          onSubmit={(event) => {
            event.preventDefault();
            void run("referral", async () => {
              await apiPost("/api/admin/community/referrals", {
                referrerPlayerId: referrerId,
                referredName,
                referredPlayerId: referredId || null,
              });
              setReferredName("");
              toast.success("Indicação registrada.");
            });
          }}
        >
          <h3 className="font-semibold">Nova indicação</h3>
          <select
            className={selectClass}
            value={referrerId}
            onChange={(event) => setReferrerId(event.target.value)}
            aria-label="Quem indicou"
          >
            {data.players.map((player) => (
              <option key={player.id} value={player.id}>
                Indicou: {player.nickname}
              </option>
            ))}
          </select>
          <Input
            value={referredName}
            onChange={(event) => setReferredName(event.target.value)}
            placeholder="Nome de quem foi indicado"
            required
            minLength={2}
          />
          <select
            className={selectClass}
            value={referredId}
            onChange={(event) => setReferredId(event.target.value)}
            aria-label="Jogador indicado, se já estiver no elenco"
          >
            <option value="">Ainda não está no elenco</option>
            {data.players.map((player) => (
              <option key={player.id} value={player.id}>
                {player.nickname} · {player.name}
              </option>
            ))}
          </select>
          <Button type="submit" disabled={busy === "referral"}>
            Registrar indicação
          </Button>
        </form>

        <ul className="space-y-3">
          {data.referrals.length === 0 ? (
            <li className="text-sm text-muted-foreground">Nenhuma indicação.</li>
          ) : (
            data.referrals.map((referral) => (
              <li key={referral.id} className="rounded-xl border border-border/50 p-4 space-y-2">
                <p className="font-medium">
                  {referral.referrer.nickname} indicou {referral.referredName}
                </p>
                <p className="text-xs text-muted-foreground">
                  {referral.status === "pending"
                    ? "Pendente"
                    : referral.status === "approved"
                      ? "Aprovada"
                      : "Recusada"}
                  {" · "}
                  {when(referral.createdAt)}
                  {referral.note ? ` · ${referral.note}` : ""}
                  {referral.status === "pending" && referral.referred
                    ? referral.hasPlayed
                      ? " · já jogou"
                      : " · ainda não jogou"
                    : ""}
                </p>
                {referral.status === "pending" ? (
                  <div className="flex flex-wrap gap-2 items-center">
                    {!referral.referred ? (
                      <select
                        className={selectClass}
                        value={linkFor[referral.id] ?? ""}
                        onChange={(event) =>
                          setLinkFor((current) => ({
                            ...current,
                            [referral.id]: event.target.value,
                          }))
                        }
                        aria-label="Vincular jogador indicado"
                      >
                        <option value="">Vincular jogador</option>
                        {data.players.map((player) => (
                          <option key={player.id} value={player.id}>
                            {player.nickname}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy === referral.id}
                      onClick={() =>
                        void run(referral.id, async () => {
                          await apiPost(`/api/admin/community/referrals/${referral.id}/approve`, {
                            referredPlayerId: referral.referred?.id || linkFor[referral.id] || undefined,
                          });
                          toast.success("Indicação aprovada.");
                        })
                      }
                    >
                      Aprovar
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy === referral.id}
                      onClick={() =>
                        void run(referral.id, async () => {
                          await apiPost(`/api/admin/community/referrals/${referral.id}/reject`);
                          toast.success("Indicação recusada.");
                        })
                      }
                    >
                      Recusar
                    </Button>
                  </div>
                ) : null}
              </li>
            ))
          )}
        </ul>
      </TabsContent>

      <TabsContent value="valores" className="pt-4">
        <form
          className="grid gap-3 sm:grid-cols-2 max-w-3xl"
          onSubmit={(event) => {
            event.preventDefault();
            const body = Object.fromEntries(
              SETTING_FIELDS.map((field) => [field.key, Number(settings[field.key])]),
            );
            void run("settings", async () => {
              await apiPut("/api/admin/community/settings", body);
              toast.success("Tabela de valores salva.");
            });
          }}
        >
          {SETTING_FIELDS.map((field) => (
            <div key={field.key} className="space-y-1">
              <Label htmlFor={field.key}>{field.label}</Label>
              <Input
                id={field.key}
                type="number"
                value={settings[field.key]}
                onChange={(event) =>
                  setSettings((current) => ({
                    ...current,
                    [field.key]: Number(event.target.value),
                  }))
                }
              />
            </div>
          ))}
          <div className="sm:col-span-2">
            <Button type="submit" disabled={busy === "settings"}>
              Salvar tabela
            </Button>
          </div>
        </form>
      </TabsContent>

      <TabsContent value="extrato" className="space-y-4 pt-4">
        <form
          className="flex flex-wrap gap-3 items-end"
          onSubmit={(event) => {
            event.preventDefault();
            void run("statement", async () => {
              const query = statementMonth ? `?month=${statementMonth}` : "";
              const result = await apiGet<Statement>(
                `/api/admin/community/players/${statementPlayer}/statement${query}`,
              );
              setStatement(result);
            });
          }}
        >
          <div className="space-y-1 min-w-56">
            <Label htmlFor="statement-player">Jogador</Label>
            <select
              id="statement-player"
              className={selectClass}
              value={statementPlayer}
              onChange={(event) => setStatementPlayer(event.target.value)}
            >
              {data.players.map((player) => (
                <option key={player.id} value={player.id}>
                  {player.nickname} · {player.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="statement-month">Mês</Label>
            <Input
              id="statement-month"
              type="month"
              value={statementMonth}
              onChange={(event) => setStatementMonth(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={busy === "statement" || !statementPlayer}>
            Ver extrato
          </Button>
        </form>
        {statement ? (
          <div className="space-y-2">
            <p className="text-sm">
              {statement.player.nickname}: <strong>{signed(statement.total)}</strong> no período
              (estornos fora da soma).
            </p>
            <div className="overflow-x-auto rounded-xl border border-border/50">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-left">
                  <tr>
                    <th className="px-3 py-2">Quando</th>
                    <th className="px-3 py-2">Tipo</th>
                    <th className="px-3 py-2">Pontos</th>
                    <th className="px-3 py-2">Referência</th>
                    <th className="px-3 py-2">Quem lançou</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {statement.entries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-4 text-muted-foreground">
                        Nenhum lançamento.
                      </td>
                    </tr>
                  ) : (
                    statement.entries.map((entry) => (
                      <tr key={entry.id} className="border-t border-border/40">
                        <td className="px-3 py-2 whitespace-nowrap">{when(entry.occurredAt)}</td>
                        <td className="px-3 py-2">
                          {entry.kindLabel}
                          {entry.automatic ? " · automático" : ""}
                          {entry.reversedAt ? " · estornado" : ""}
                        </td>
                        <td className="px-3 py-2">{signed(entry.points)}</td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {entry.matchLabel || entry.note || "—"}
                        </td>
                        <td className="px-3 py-2">{entry.createdBy}</td>
                        <td className="px-3 py-2">
                          {entry.reversedAt ? null : (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={busy === entry.id}
                              onClick={() => {
                                if (!window.confirm("Estornar este lançamento?")) return;
                                void run(entry.id, async () => {
                                  await apiPost(`/api/admin/community/entries/${entry.id}/reverse`);
                                  const query = statementMonth ? `?month=${statementMonth}` : "";
                                  setStatement(
                                    await apiGet<Statement>(
                                      `/api/admin/community/players/${statementPlayer}/statement${query}`,
                                    ),
                                  );
                                  toast.success("Lançamento estornado.");
                                });
                              }}
                            >
                              Estornar
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </TabsContent>
    </Tabs>
  );
}
