import Image from "next/image";
import { apiGet } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { LEAGUE_LOGO_ALT, LEAGUE_LOGO_SRC } from "@/lib/brand";
import { pageMetadata } from "@/lib/seo";
import { StoreShowcase } from "@/components/store/StoreShowcase";
import type { StoreCatalog } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata = pageMetadata({
  title: "Loja",
  description:
    "Camisa de jogo, agasalho, boné e garrafa da Liga S.F.L e dos times. A produção e a venda são da WĒV.",
  path: "/loja",
});

export default async function LojaPage() {
  let catalog: StoreCatalog | null = null;
  let error: string | null = null;
  try {
    catalog = await apiGet<StoreCatalog>("/api/store");
  } catch (err) {
    error =
      err instanceof ApiError
        ? err.message
        : "Não foi possível carregar a loja.";
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-5 sm:py-12 space-y-10">
      <header className="relative overflow-hidden rounded-3xl bg-brand-bar px-6 py-10 text-brand-bar-foreground sm:px-10">
        <div className="flex items-center gap-4">
          <Image
            src={LEAGUE_LOGO_SRC}
            alt={LEAGUE_LOGO_ALT}
            width={72}
            height={72}
            className="rounded-full ring-1 ring-white/20"
            priority
          />
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/70">
              Campeonato S.F.L
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">Loja</h1>
          </div>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/80 sm:text-base">
          Camisa de jogo com nome e número, agasalho, boné e garrafa da liga e de
          cada time. A produção e a venda são da{" "}
          <a
            href="https://www.bywev.com"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-white underline underline-offset-2"
          >
            WĒV
          </a>
          , que monta a loja do time. Aqui você vê a vitrine e segue para a compra.
        </p>
      </header>

      {error || !catalog ? (
        <p className="text-sm text-destructive">
          {error ?? "Não foi possível carregar a loja."}
        </p>
      ) : (
        <StoreShowcase catalog={catalog} />
      )}
    </div>
  );
}
