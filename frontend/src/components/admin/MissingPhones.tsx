"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { apiPatch } from "@/lib/api";
import { maskBrazilMobile } from "@/lib/phone-br";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Row = { id: string; name: string; nickname: string; isActive: boolean };

export function MissingPhones({ players }: { players: Row[] }) {
  const router = useRouter();
  const [phones, setPhones] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  if (players.length === 0) return null;

  async function save(player: Row) {
    const phone = phones[player.id]?.trim();
    if (!phone) {
      toast.error("Digite o celular.");
      return;
    }
    setBusy(player.id);
    try {
      await apiPatch(`/api/admin/players/${player.id}`, { phone });
      toast.success(`Celular de ${player.nickname} salvo.`);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
      <div>
        <h2 className="font-semibold">Faltando telefone</h2>
        <p className="text-sm text-muted-foreground">
          {players.length === 1
            ? "1 jogador antigo sem celular."
            : `${players.length} jogadores antigos sem celular.`}{" "}
          O nome e o celular são o mínimo para cobrar. Preencha aqui, sem abrir o cadastro inteiro.
        </p>
      </div>
      <ul className="space-y-2">
        {players.map((player) => (
          <li key={player.id} className="flex flex-col gap-2 rounded-xl bg-card p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 sm:w-56">
              <p className="font-medium truncate">{player.nickname}</p>
              <p className="text-xs text-muted-foreground truncate">{player.name}</p>
            </div>
            <Input
              inputMode="tel"
              autoComplete="tel"
              placeholder="(11) 98888-7777"
              aria-label={`Celular de ${player.name}`}
              value={phones[player.id] ?? ""}
              onChange={(event) =>
                setPhones((current) => ({
                  ...current,
                  [player.id]: maskBrazilMobile(event.target.value),
                }))
              }
            />
            <Button type="button" disabled={busy === player.id} onClick={() => void save(player)}>
              Salvar
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
