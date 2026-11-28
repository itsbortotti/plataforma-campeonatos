"use server";

import { revalidatePath } from "next/cache";
import { apiPatch } from "@/lib/api-server";

export type StoreProductPatch = {
  name: string;
  description: string;
  priceFrom: string | null;
  externalUrl: string | null;
  active: boolean;
  sortOrder: number;
};

export async function updateStoreProduct(
  id: string,
  patch: StoreProductPatch,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await apiPatch(`/api/admin/store/products/${id}`, patch);
    revalidatePath("/admin/loja");
    revalidatePath("/loja");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Não foi possível salvar.",
    };
  }
}
