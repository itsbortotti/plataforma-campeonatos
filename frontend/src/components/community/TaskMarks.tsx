"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ClipboardList, Handshake, Package, UserPlus, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type TaskInfo = {
  id: string;
  code: string;
  name: string;
  points: number;
  active: boolean;
  requiresNote: boolean;
  scope: "match" | "month";
  sortOrder?: number;
};

type PlayerRow = {
  playerId: string;
  name: string;
  nickname: string;
  teamName: string;
  attendance: "presence" | "no_show" | null;
  basePoints: number;
  taskMarks: Array<{ taskId: string; note: string | null }>;
};

type Context = {
  match: { id: string; label: string; monthClosed: boolean };
  tasks: TaskInfo[];
  players: PlayerRow[];
};

type Cell = { active: boolean; note: string };

function signed(points: number) {
  return points > 0 ? `+${points}` : String(points);
}

function fold(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

const TASK_ICON: Record<string, LucideIcon> = {
  store_gear: Package,
  live_stats: ClipboardList,
  paying_guest: UserPlus,
  sponsor: Handshake,
};

function iconFor(code: string) {
  return TASK_ICON[code] ?? Package;
}

function notePlaceholder(code: string) {
  if (code === "paying_guest") return "Nome de quem veio avulso";
  if (code === "sponsor") return "Nome do patrocinador";
  return "Observação";
}

function draftsFrom(data: Context): Record<string, Record<string, Cell>> {
  const next: Record<string, Record<string, Cell>> = {};
  for (const player of data.players) {
    const cells: Record<string, Cell> = {};
    for (const task of data.tasks) {
      const saved = player.taskMarks.find((mark) => mark.taskId === task.id);
      cells[task.id] = { active: Boolean(saved), note: saved?.note ?? "" };
    }
    next[player.playerId] = cells;
  }
  return next;
}

export function TaskMarks({
  matchId,
  mode,
}: {
  matchId: string;
  mode: "admin" | "captain";
}) {
  const [context, setContext] = useState<Context | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, Cell>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [onlyPresent, setOnlyPresent] = useState(false);

  const base =
    mode === "admin"
      ? `/api/admin/community/matches/${matchId}`
      : `/api/captain/community/matches/${matchId}`;

  useEffect(() => {
    let cancelled = false;
    setContext(null);
    setError(null);
    setSaved(null);
    apiGet<Context>(base)
      .then((data) => {
        if (cancelled) return;
        setContext(data);
        setDrafts(draftsFrom(data));
        setOnlyPresent(data.players.some((player) => player.attendance === "presence"));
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

  const tasks = context?.tasks ?? [];
  const visibleTasks = useMemo(() => {
    if (!context) return [];
    const marked = new Set(
      context.players.flatMap((player) => player.taskMarks.map((mark) => mark.taskId)),
    );
    return tasks
      .filter((task) => task.active || marked.has(task.id))
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [context, tasks]);

  const players = useMemo(() => {
    if (!context) return [];
    const needle = fold(query.trim());
    return context.players.filter((player) => {
      if (onlyPresent && player.attendance !== "presence") return false;
      if (!needle) return true;
      return fold(`${player.nickname} ${player.name}`).includes(needle);
    });
  }, [context, onlyPresent, query]);

  function cell(playerId: string, taskId: string): Cell {
    return drafts[playerId]?.[taskId] ?? { active: false, note: "" };
  }

  function livePoints(player: PlayerRow) {
    return tasks.reduce((total, task) => {
      return total + (cell(player.playerId, task.id).active ? task.points : 0);
    }, player.basePoints);
  }

  function setCell(playerId: string, taskId: string, patch: Partial<Cell>) {
    setSaved(null);
    setDrafts((current) => {
      const previous = current[playerId]?.[taskId] ?? { active: false, note: "" };
      return {
        ...current,
        [playerId]: {
          ...current[playerId],
          [taskId]: { ...previous, ...patch },
        },
      };
    });
  }

  function toggle(playerId: string, task: TaskInfo) {
    const current = cell(playerId, task.id);
    if (!current.active && !task.active) return;
    setCell(playerId, task.id, { active: !current.active });
  }

  async function save() {
    if (!context) return;
    for (const player of context.players) {
      for (const task of tasks) {
        const draft = cell(player.playerId, task.id);
        if (draft.active && task.requiresNote && draft.note.trim().length < 2) {
          toast.error(`Anote o nome em ${task.name} para ${player.nickname}.`);
          return;
        }
      }
    }
    setBusy(true);
    try {
      const savedContext = await apiPost<Context>(`${base}/tasks`, {
        marks: context.players.flatMap((player) =>
          tasks.flatMap((task) => {
            const draft = cell(player.playerId, task.id);
            const saved = player.taskMarks.find((mark) => mark.taskId === task.id);
            const note = draft.note.trim();
            const savedNote = saved?.note?.trim() ?? "";
            const changed = draft.active !== Boolean(saved) || (draft.active && note !== savedNote);
            if (task.scope === "month" && !changed) return [];
            return [
              {
                playerId: player.playerId,
                taskId: task.id,
                active: draft.active,
                note: note || null,
                ...(task.scope === "month" ? { explicit: true } : {}),
              },
            ];
          }),
        ),
      });
      setContext(savedContext);
      setDrafts(draftsFrom(savedContext));
      const on = savedContext.players.reduce(
        (total, player) => total + player.taskMarks.length,
        0,
      );
      const message = `Tarefas salvas. ${on} marca${on === 1 ? "" : "s"} neste jogo. Dá para editar de novo.`;
      setSaved(message);
      toast.success("Tarefas salvas.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!context) return <p className="text-sm text-muted-foreground">Carregando jogadores…</p>;

  const closed = context.match.monthClosed;
  const teams = new Map<string, PlayerRow[]>();
  for (const player of players) {
    const list = teams.get(player.teamName) ?? [];
    list.push(player);
    teams.set(player.teamName, list);
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">
          Toque para marcar e toque de novo para desmarcar. O ponto ao lado é só leitura:
          ele vem da configuração e não se edita aqui.
        </p>
        {mode === "admin" ? (
          <Link href="/admin/comunidade/tarefas" className="text-sm font-semibold underline">
            Configurar pontos das tarefas
          </Link>
        ) : null}
      </div>

      {closed ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          O mês deste jogo já foi fechado. As marcas não podem mudar.
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="rounded-2xl border border-primary/40 bg-primary/10 px-3 py-2 text-sm font-medium">
          {saved}
        </p>
      ) : null}

      <Input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Buscar por nome"
        aria-label="Buscar jogador"
        className="h-12 text-base"
      />

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-pressed={!onlyPresent}
          onClick={() => setOnlyPresent(false)}
          className={`min-h-12 rounded-2xl border px-3 text-sm font-semibold ${
            !onlyPresent ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"
          }`}
        >
          Elenco do jogo
        </button>
        <button
          type="button"
          aria-pressed={onlyPresent}
          onClick={() => setOnlyPresent(true)}
          className={`min-h-12 rounded-2xl border px-3 text-sm font-semibold ${
            onlyPresent ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"
          }`}
        >
          Quem apareceu
        </button>
      </div>

      {visibleTasks.length > 0 ? (
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] leading-none text-muted-foreground">
          {visibleTasks.map((task) => {
            const Icon = iconFor(task.code);
            return (
              <li key={task.id} className="inline-flex items-center gap-1">
                <Icon className="size-3.5" aria-hidden />
                <span>
                  {task.name} {signed(task.points)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      {visibleTasks.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhuma tarefa ativa. O admin define os pontos na configuração.
        </p>
      ) : players.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {query.trim()
            ? "Nenhum jogador com esse nome."
            : "Ninguém marcado como presente. Mostre o elenco do jogo para marcar mesmo assim."}
        </p>
      ) : (
        <div className="space-y-5">
          {[...teams.entries()].map(([teamName, teamPlayers]) => (
            <section key={teamName} className="space-y-3">
              <h3 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">
                {teamName}
              </h3>
              <ul className="divide-y divide-border/40 overflow-hidden rounded-2xl border border-border/60">
                {teamPlayers.map((player) => {
                  const total = livePoints(player);
                  const noted = visibleTasks.filter(
                    (task) => task.requiresNote && cell(player.playerId, task.id).active,
                  );
                  return (
                    <li key={player.playerId} className="bg-card px-2 py-1.5">
                      <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="truncate text-sm font-semibold">{player.nickname}</p>
                            <p className="shrink-0 text-sm font-black tabular-nums">{signed(total)}</p>
                          </div>
                          <p className="truncate text-[11px] text-muted-foreground">{player.name}</p>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          {visibleTasks.map((task) => {
                            const draft = cell(player.playerId, task.id);
                            const Icon = iconFor(task.code);
                            return (
                              <button
                                key={task.id}
                                type="button"
                                aria-pressed={draft.active}
                                aria-label={`${task.name}, ${signed(task.points)}`}
                                disabled={closed || (!draft.active && !task.active)}
                                onClick={() => toggle(player.playerId, task)}
                                className={`flex size-11 items-center justify-center rounded-xl border disabled:opacity-40 ${
                                  draft.active
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border bg-background text-foreground"
                                }`}
                              >
                                <Icon className="size-5" aria-hidden />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      {noted.map((task) => (
                        <Input
                          key={task.id}
                          value={cell(player.playerId, task.id).note}
                          disabled={closed}
                          maxLength={120}
                          placeholder={notePlaceholder(task.code)}
                          aria-label={notePlaceholder(task.code)}
                          className="mt-1 h-11 text-base"
                          onChange={(event) =>
                            setCell(player.playerId, task.id, { note: event.target.value })
                          }
                        />
                      ))}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <div className="sticky bottom-2 z-20 rounded-2xl border border-border bg-background/95 p-2 shadow-lg backdrop-blur">
        <Button
          type="button"
          className="h-12 w-full text-base"
          disabled={busy || closed || visibleTasks.length === 0}
          onClick={() => void save()}
        >
          {busy ? "Salvando..." : "Salvar tarefas"}
        </Button>
      </div>
    </div>
  );
}
