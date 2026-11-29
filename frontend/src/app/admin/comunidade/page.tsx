import Link from "next/link";
import { apiGet } from "@/lib/api-server";
import { ApiError } from "@/lib/api-error";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import {
  CommunityPanel,
  type CommunityOverview,
} from "@/components/admin/CommunityPanel";
import { buttonVariants } from "@/components/ui/button";

export const dynamic = "force-dynamic";

function currentMonth() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  })
    .format(new Date())
    .slice(0, 7);
}

export default async function ComunidadeAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const params = await searchParams;
  const month =
    params.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month)
      ? params.month
      : currentMonth();

  let data: CommunityOverview | null = null;
  let error: string | null = null;
  try {
    data = await apiGet<CommunityOverview>(`/api/admin/community?month=${month}`);
  } catch (err) {
    error = err instanceof ApiError ? err.message : "Não foi possível carregar a Comunidade SFL.";
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Comunidade SFL"
        description="Marque as tarefas do jogo. Os pontos de cada tarefa ficam na configuração. Pagar em dia e votar nas notas continuam automáticos."
        actions={
          <Link href="/admin/comunidade/tarefas" className={buttonVariants({ variant: "outline" })}>
            Configurar tarefas
          </Link>
        }
      />
      {error || !data ? (
        <p className="text-sm text-destructive">{error ?? "Sem dados."}</p>
      ) : (
        <CommunityPanel data={data} />
      )}
    </div>
  );
}
