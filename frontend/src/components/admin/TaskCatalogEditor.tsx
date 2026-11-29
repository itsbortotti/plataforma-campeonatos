"use client";

import { useState } from "react";
import { toast } from "sonner";
import { apiPut } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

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
      <ul className="space-y-3">
        {rows.map((row) => (
          <li key={row.id} className="space-y-3 rounded-2xl border border-border/60 bg-card p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                {row.scope === "month" ? "Jogo ou lançamento do mês" : "Por jogo"}
                {row.requiresNote ? " · pede observação" : ""}
              </p>
              <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={row.active}
                  onChange={(event) => patch(row.id, { active: event.target.checked })}
                />
                Ativa
              </label>
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${row.id}-name`}>Nome</Label>
              <Input
                id={`${row.id}-name`}
                value={row.name}
                maxLength={80}
                className="h-12 text-base"
                onChange={(event) => patch(row.id, { name: event.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor={`${row.id}-points`}>Pontos</Label>
                <Input
                  id={`${row.id}-points`}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={50}
                  value={row.points}
                  className="h-12 text-base"
                  onChange={(event) => patch(row.id, { points: Number(event.target.value) })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${row.id}-order`}>Ordem</Label>
                <Input
                  id={`${row.id}-order`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={999}
                  value={row.sortOrder}
                  className="h-12 text-base"
                  onChange={(event) => patch(row.id, { sortOrder: Number(event.target.value) })}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{row.detail}</p>
          </li>
        ))}
      </ul>
      <Button type="submit" className="h-12 w-full text-base sm:w-auto" disabled={busy}>
        {busy ? "Salvando..." : "Salvar configuração"}
      </Button>
    </form>
  );
}
