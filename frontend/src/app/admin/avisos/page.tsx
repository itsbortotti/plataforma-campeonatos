import { apiGet } from "@/lib/api-server";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { NoticeForm, type NoticeRow } from "./NoticeForm";

export default async function NoticesPage() {
  let notices: NoticeRow[] = [];
  let error: string | null = null;
  try {
    notices = await apiGet<NoticeRow[]>("/api/admin/notices");
  } catch (err) {
    error = err instanceof Error ? err.message : "Não foi possível carregar os avisos.";
  }
  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Avisos"
        description="A faixa aparece na home e no portal do jogador até a data de validade."
      />
      {error ? <p className="text-sm text-destructive">{error}</p> : <NoticeForm notices={notices} />}
    </div>
  );
}
