"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { apiPost } from "@/lib/api";
import { formatStoredPhone } from "@/lib/phone-br";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export type PendingPlayer = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  cpfMasked: string | null;
  createdAt: string;
};

export function RegistrationsQueue({
  items,
  teams,
}: {
  items: PendingPlayer[];
  teams: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function approve(event: React.FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(id);
    try {
      await apiPost(`/api/admin/registrations/${id}/approve`, {
        teamId: String(data.get("teamId")),
        feeType: String(data.get("feeType")),
      });
      toast.success("Cadastro aprovado.");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível aprovar.");
    } finally {
      setBusy(null);
    }
  }

  async function reject(id: string) {
    setBusy(id);
    try {
      await apiPost(`/api/admin/registrations/${id}/reject`, {});
      toast.success("Cadastro recusado.");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível recusar.");
    } finally {
      setBusy(null);
    }
  }

  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">Nenhum cadastro pendente.</p>;
  }

  return (
    <ul className="space-y-3">
      {items.map((player) => (
        <li key={player.id} className="rounded-2xl border border-border/60 bg-card p-4">
          <p className="text-lg font-black">{player.name}</p>
          <p className="text-sm text-muted-foreground">{player.email}</p>
          <p className="text-sm text-muted-foreground">{formatStoredPhone(player.phone)}</p>
          <p className="text-sm text-muted-foreground">CPF {player.cpfMasked ?? "—"}</p>
          <form className="mt-3 grid gap-3" onSubmit={(event) => void approve(event, player.id)}>
            <div className="space-y-1">
              <Label htmlFor={`team-${player.id}`}>Time</Label>
              <select id={`team-${player.id}`} name="teamId" required className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm">
                <option value="">Escolha o time</option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>{team.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor={`type-${player.id}`}>Tipo</Label>
              <select id={`type-${player.id}`} name="feeType" defaultValue="mensalista" className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm">
                <option value="mensalista">Mensalista</option>
                <option value="avulso">Avulso</option>
              </select>
            </div>
            <div className="flex gap-2">
              <Button type="submit" className="min-h-11 flex-1" disabled={busy === player.id}>Aprovar</Button>
              <Button type="button" variant="outline" className="min-h-11" disabled={busy === player.id} onClick={() => void reject(player.id)}>
                Recusar
              </Button>
            </div>
          </form>
        </li>
      ))}
    </ul>
  );
}
