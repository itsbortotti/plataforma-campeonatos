"use client";

import { useBrand } from "@/components/BrandProvider";
import { SponsorLogo } from "@/components/sponsors/SponsorLogo";
import { resolveSponsors, type SponsorBrand } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * Grade dos patrocinadores. O mesmo cartão e o mesmo vão em toda faixa,
 * na home, no campeonato, no rodapé e no portal.
 */
export function SponsorsStrip({
  variant = "section",
  sponsors,
  className,
}: {
  variant?: "section" | "bar";
  sponsors?: SponsorBrand[];
  className?: string;
}) {
  const brand = useBrand();
  const list = sponsors ?? resolveSponsors(brand);
  if (list.length === 0) return null;

  const grid = (
    <ul className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
      {list.map((sponsor) => (
        <li key={sponsor.id} className="flex shrink-0">
          <SponsorLogo sponsor={sponsor} />
        </li>
      ))}
    </ul>
  );

  if (variant === "bar") {
    return (
      <div className={cn("mx-auto max-w-6xl px-4 py-8 sm:px-5", className)}>
        <p className="mb-4 text-center text-[10px] font-bold uppercase tracking-[0.22em] text-brand-bar-foreground/55">
          Patrocinadores
        </p>
        {grid}
      </div>
    );
  }

  return (
    <section
      className={cn("border-b border-border/50 bg-card", className)}
    >
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-5 sm:py-10">
        <p className="mb-6 text-center text-[10px] font-bold uppercase tracking-[0.22em] text-muted-foreground">
          Patrocinadores
        </p>
        {grid}
      </div>
    </section>
  );
}
