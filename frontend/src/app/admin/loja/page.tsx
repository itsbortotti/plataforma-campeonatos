import { apiGet } from "@/lib/api-server";
import { ApiError } from "@/lib/api-error";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { StoreAdmin } from "@/components/admin/StoreAdmin";
import type { StoreAdminData } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function LojaAdminPage() {
  let data: StoreAdminData | null = null;
  let error: string | null = null;
  try {
    data = await apiGet<StoreAdminData>("/api/admin/store");
  } catch (err) {
    error = err instanceof ApiError ? err.message : "Não foi possível carregar a loja.";
  }

  const stamp = data
    ? `${data.products.map((product) => product.updatedAt).join()}#${data.interests.length}`
    : "vazio";

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Loja"
        description="Vitrine da Liga S.F.L e de cada time. O link manda o comprador para a WĒV. Sem link, a página anota quem quer a peça."
      />
      {error || !data ? (
        <p className="text-sm text-destructive">{error ?? "Sem dados."}</p>
      ) : (
        <StoreAdmin key={stamp} data={data} />
      )}
    </div>
  );
}
