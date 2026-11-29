"use client";

import { useState } from "react";
import { toast } from "sonner";
import { apiPut } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const HIDDEN_CODES = new Set(["fetch_ball", "carry_bags", "uniforms", "water"]);

export type TaskCatalogRow = {
  id: string;
  code: string;
  name: string;
  points: number;
  active: boolean;
  sortOrder: number;
  requiresNote: boolean;
  scope: "match" | "month";
  detail: string;
};

export function TaskCatalogEditor({ initial }: { initial: TaskCatalogRow[] }) {
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  function patch(id: string, next: Partial<TaskCatalogRow>) {
    setSaved(null);
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...next } : row)));
  }

  async function save() {
    setBusy(true);
    try {
      const result = await apiPut<{ tasks: TaskCatalogRow[] }>("/api/admin/community/tasks", {
        tasks: rows.map((row) => ({
          id: row.id,
          name: row.name,
          points: Number(row.points),
          active: row.active,
          sortOrder: Number(row.sortOrder),
        })),
      });
      setRows(result.tasks);
      const message = "Configuração salva. A marcação passa a usar estes pontos.";
      setSaved(message);
      toast.success("Pontos das tarefas salvos.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-4 max-w-3xl"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p className="text-sm text-muted-foreground">
        Aqui se define quanto cada tarefa vale. Na marcação do jogo o capitão e o admin
        só ligam e desligam a tarefa. O ponto não aparece como campo editável lá.
      </p>
      {saved ? (
        <p role="status" className="rounded-2xl border border-primary/40 bg-primary/10 px-3 py-2 text-sm font-medium">
          {saved}
        </p>
      ) : null}
      <ul className="space-y-2">
        {rows
          .filter((row) => !HIDDEN_CODES.has(row.code))
          .map((row) => (
          <li key={row.id} className="space-y-2 rounded-2xl border border-border/60 bg-card px-3 py-2">
            <div className="flex items-center gap-2">
              <Input
                id={`${row.id}-name`}
                aria-label={`Nome de ${row.name}`}
                value={row.name}
                maxLength={80}
                className="h-11 text-base"
                onChange={(event) => patch(row.id, { name: event.target.value })}
              />
              <label className="flex h-11 shrink-0 items-center gap-1.5 text-sm font-semibold">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={row.active}
                  onChange={(event) => patch(row.id, { active: event.target.checked })}
                />
                Ativa
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input
                id={`${row.id}-points`}
                aria-label={`Pontos de ${row.name}`}
                type="number"
                inputMode="numeric"
                min={1}
                max={50}
                value={row.points}
                className="h-11 text-base"
                onChange={(event) => patch(row.id, { points: Number(event.target.value) })}
              />
              <Input
                id={`${row.id}-order`}
                aria-label={`Ordem de ${row.name}`}
                type="number"
                inputMode="numeric"
                min={0}
                max={999}
                value={row.sortOrder}
                className="h-11 text-base"
                onChange={(event) => patch(row.id, { sortOrder: Number(event.target.value) })}
              />
            </div>
          </li>
        ))}
      </ul>
      <Button type="submit" className="h-12 w-full text-base sm:w-auto" disabled={busy}>
        {busy ? "Salvando..." : "Salvar configuração"}
      </Button>
    </form>
  );
}
