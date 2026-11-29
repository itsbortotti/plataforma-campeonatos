import Link from "next/link";
import { apiGet } from "@/lib/api-server";
import { ApiError } from "@/lib/api-error";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import {
  TaskCatalogEditor,
  type TaskCatalogRow,
} from "@/components/admin/TaskCatalogEditor";
import { buttonVariants } from "@/components/ui/button";

export const dynamic = "force-dynamic";

export default async function CommunityTasksPage() {
  let tasks: TaskCatalogRow[] | null = null;
  let error: string | null = null;
  try {
    const data = await apiGet<{ tasks: TaskCatalogRow[] }>("/api/admin/community/tasks");
    tasks = data.tasks;
  } catch (err) {
    error = err instanceof ApiError ? err.message : "Não foi possível carregar as tarefas.";
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Pontos das tarefas"
        description="Configuração da Comunidade SFL. Nome, pontos, ativo e ordem. A marcação do jogo só usa estes valores."
        actions={
          <Link href="/admin/comunidade" className={buttonVariants({ variant: "outline" })}>
            Voltar à marcação
          </Link>
        }
      />
      {error || !tasks ? (
        <p className="text-sm text-destructive">{error ?? "Sem tarefas."}</p>
      ) : (
        <TaskCatalogEditor initial={tasks} />
      )}
    </div>
  );
}
