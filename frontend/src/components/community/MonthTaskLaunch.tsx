"use client";

import { useState } from "react";
import { toast } from "sonner";
import { apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type TaskRow = {
  id: string;
  name: string;
  points: number;
  active: boolean;
  scope: "match" | "month";
  requiresNote: boolean;
};

type PlayerOption = { id: string; name: string; nickname: string };

const selectClass =
  "h-12 w-full rounded-lg border border-input bg-transparent px-2 text-base";

function signed(points: number) {
  return points > 0 ? `+${points}` : String(points);
}

export function MonthTaskLaunch({
  tasks,
  players,
  month,
  onSaved,
}: {
  tasks: TaskRow[];
  players: PlayerOption[];
  month: string;
  onSaved?: () => void;
}) {
  const monthTasks = tasks.filter((task) => task.scope === "month" && task.active);
  const [taskId, setTaskId] = useState(monthTasks[0]?.id ?? "");
  const [playerId, setPlayerId] = useState(players[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const task = monthTasks.find((item) => item.id === taskId) ?? monthTasks[0];

  if (!task) return null;

  return (
    <form
      className="space-y-3 rounded-2xl border border-border/60 p-4 max-w-xl"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void apiPost("/api/admin/community/tasks/month", {
          taskId: task.id,
          playerId,
          note: note.trim(),
          month,
        })
          .then(() => {
            setNote("");
            onSaved?.();
            toast.success("Lançamento do mês salvo.");
          })
          .catch((error: unknown) => {
            toast.error(error instanceof Error ? error.message : "Não foi possível lançar.");
          })
          .finally(() => setBusy(false));
      }}
    >
      <div>
        <h3 className="font-semibold">Lançamento fora do jogo</h3>
        <p className="text-sm text-muted-foreground">
          Uma vez por jogador neste mês, sem escolher uma partida. Marcar de novo
          atualiza a mesma marca. O ponto continua sendo o da configuração:{" "}
          <span className="font-semibold text-foreground">{signed(task.points)}</span>.
        </p>
      </div>
      {monthTasks.length > 1 ? (
        <select
          className={selectClass}
          value={task.id}
          aria-label="Tarefa do mês"
          onChange={(event) => setTaskId(event.target.value)}
        >
          {monthTasks.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      ) : (
        <p className="font-medium">{task.name}</p>
      )}
      <div className="space-y-1">
        <Label htmlFor="month-task-player">Jogador</Label>
        <select
          id="month-task-player"
          className={selectClass}
          value={playerId}
          onChange={(event) => setPlayerId(event.target.value)}
        >
          {players.map((player) => (
            <option key={player.id} value={player.id}>
              {player.nickname} · {player.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="month-task-note">
          {task.requiresNote ? "Nome do patrocinador" : "Observação"}
        </Label>
        <Input
          id="month-task-note"
          value={note}
          maxLength={120}
          required={task.requiresNote}
          minLength={task.requiresNote ? 2 : undefined}
          className="h-12 text-base"
          placeholder="Quem foi trazido"
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      <Button type="submit" className="h-12" disabled={busy || !playerId}>
        {busy ? "Salvando..." : "Lançar no mês"}
      </Button>
    </form>
  );
}
