import { apiGet } from "@/lib/api-server";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { RegistrationsQueue, type PendingPlayer } from "./RegistrationsQueue";

export default async function PendingRegistrationsPage() {
  let items: PendingPlayer[] = [];
  let teams: Array<{ id: string; name: string }> = [];
  let error: string | null = null;
  try {
    const [queue, teamPage] = await Promise.all([
      apiGet<{ items: PendingPlayer[] }>("/api/admin/registrations"),
      apiGet<{ items?: Array<{ id: string; name: string }>; } | Array<{ id: string; name: string }>>("/api/admin/teams?pageSize=100"),
    ]);
    items = queue.items;
    teams = Array.isArray(teamPage) ? teamPage : teamPage.items ?? [];
  } catch (err) {
    error = err instanceof Error ? err.message : "Não foi possível abrir a fila.";
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Cadastros pendentes"
        description="Aprove escolhendo o time e se o jogador é avulso ou mensalista. Só o mensalista entra na mensalidade do mês."
      />
      {error ? <p className="text-sm text-destructive">{error}</p> : <RegistrationsQueue items={items} teams={teams} />}
    </div>
  );
}
