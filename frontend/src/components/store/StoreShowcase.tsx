"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { TeamBadge } from "@/components/TeamBadge";
import { Button, buttonVariants } from "@/components/ui/button";
import { ProductMockup } from "@/components/store/ProductMockup";
import { InterestDialog } from "@/components/store/InterestDialog";
import { cn } from "@/lib/utils";
import {
  LEAGUE_CREST_FALLBACK,
  formatBrlFrom,
  type StoreCatalog,
  type StoreProduct,
  type StoreScope,
} from "@/lib/store";

type Ask = { product: StoreProduct; scope: StoreScope };

function productsOf(catalog: StoreCatalog, teamId: string | null) {
  return catalog.products
    .filter((product) => product.teamId === teamId)
    .slice()
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "pt-BR"),
    );
}

function scopeLogo(scope: StoreScope) {
  if (scope.logoUrl) return scope.logoUrl;
  if (scope.id == null) return LEAGUE_CREST_FALLBACK;
  return null;
}

export function StoreShowcase({ catalog }: { catalog: StoreCatalog }) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const league = catalog.league;
  const sections = [league, ...catalog.teams];

  return (
    <div className="space-y-12">
      <nav aria-label="Times da loja" className="flex gap-2 overflow-x-auto pb-1">
        {sections.map((scope) => (
          <a
            key={scope.id ?? "liga"}
            href={`#loja-${scope.id ?? "liga"}`}
            className="shrink-0 rounded-full bg-accent/60 px-3 py-1.5 text-xs font-semibold hover:bg-accent"
          >
            {scope.shortName}
          </a>
        ))}
      </nav>

      {sections.map((scope) => {
        const products = productsOf(catalog, scope.id);
        const logo = scopeLogo(scope);
        return (
          <section
            key={scope.id ?? "liga"}
            id={`loja-${scope.id ?? "liga"}`}
            className="scroll-mt-24 space-y-4"
          >
            <header className="flex items-center gap-3">
              <TeamBadge
                name={scope.name}
                shortName={scope.shortName}
                primaryColor={scope.primaryColor}
                logoUrl={logo}
                size="lg"
              />
              <div>
                <h2 className="text-xl font-black tracking-tight">{scope.name}</h2>
                <p className="text-sm text-muted-foreground">
                  {scope.id == null
                    ? "Peças da liga, para jogador e torcida."
                    : "Loja do time, produzida pela WĒV."}
                </p>
              </div>
            </header>
            {products.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum produto nesta vitrine.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {products.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    scope={scope}
                    logoUrl={logo}
                    onAsk={() => setAsk({ product, scope })}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}

      {ask ? (
        <InterestDialog
          key={ask.product.id}
          product={ask.product}
          scopeName={ask.scope.name}
          teams={catalog.teams}
          onClose={() => setAsk(null)}
        />
      ) : null}
    </div>
  );
}

function ProductCard({
  product,
  scope,
  logoUrl,
  onAsk,
}: {
  product: StoreProduct;
  scope: StoreScope;
  logoUrl: string | null;
  onAsk: () => void;
}) {
  const price = formatBrlFrom(product.priceFrom);
  const buy = product.active && product.externalUrl;
  const ask = product.active && !product.externalUrl;

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10">
      <div
        className="px-4 pt-4"
        style={{
          background: `linear-gradient(180deg, ${scope.primaryColor}22 0%, transparent 72%)`,
        }}
      >
        <ProductMockup
          kind={product.kind}
          name={product.name}
          scopeName={scope.name}
          primaryColor={scope.primaryColor}
          secondaryColor={scope.secondaryColor}
          logoUrl={logoUrl}
          shortName={scope.shortName}
        />
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="font-bold tracking-tight">{product.name}</h3>
        <p className="text-sm text-muted-foreground">{product.description}</p>
        {price ? (
          <p className="text-sm font-semibold">A partir de {price}</p>
        ) : null}
        <div className="mt-auto pt-2">
          {buy ? (
            <a
              href={product.externalUrl ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants(), "w-full")}
            >
              Comprar na WĒV
              <ExternalLink className="size-3.5" />
            </a>
          ) : ask ? (
            <Button type="button" className="w-full" onClick={onAsk}>
              Quero a minha
            </Button>
          ) : (
            <Button type="button" variant="outline" className="w-full" disabled>
              Em breve
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
