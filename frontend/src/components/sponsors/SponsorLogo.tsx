"use client";

import { useState } from "react";
import Image from "next/image";
import {
  sponsorCardBackground,
  sponsorImageSrc,
  sponsorLinkHref,
  type SponsorBrand,
} from "@/lib/brand";
import { cn } from "@/lib/utils";

export type SponsorLogoData = Pick<
  SponsorBrand,
  "name" | "imageUrl" | "linkUrl" | "cardBackground"
> & { id?: string };

/**
 * Cartão fixo do patrocinador: 120×60 no mobile e 160×80 a partir de sm.
 * A arte fica inteira (object-contain), com padding, sem corte nem distorção.
 */
export function SponsorLogo({
  sponsor,
  linked = true,
}: {
  sponsor: SponsorLogoData;
  linked?: boolean;
}) {
  const name = sponsor.name.trim() || "Patrocinador";
  const imageUrl = sponsorImageSrc(sponsor.imageUrl);
  const tone = sponsorCardBackground({
    id: sponsor.id ?? "",
    cardBackground: sponsor.cardBackground,
  });
  const href = linked ? sponsorLinkHref(sponsor.linkUrl) : null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === imageUrl;

  const showImage = imageUrl.length > 0 && !failed;
  // Remoto e SVG passam direto. O otimizador do next/image lança erro
  // se o host não está em remotePatterns, e aí o fallback do nome não roda.
  const localRaster =
    imageUrl.startsWith("/") &&
    !imageUrl.startsWith("//") &&
    !/\.svg(?:$|\?)/i.test(imageUrl);
  const card = (
    <span
      data-sponsor-logo=""
      data-card-background={tone}
      title={name}
      className={cn(
        "relative block h-[60px] w-[120px] shrink-0 overflow-hidden rounded-xl border shadow-sm sm:h-20 sm:w-40",
        tone === "dark"
          ? "border-white/15 bg-neutral-950 text-neutral-100 shadow-black/40"
          : "border-neutral-200 bg-white text-neutral-800 shadow-black/10",
      )}
    >
      <span className="absolute inset-2 sm:inset-2.5">
        {showImage ? (
          <Image
            src={imageUrl}
            alt={name}
            title={name}
            fill
            sizes="(max-width: 640px) 120px, 160px"
            unoptimized={!localRaster}
            className="object-contain object-center"
            onError={() => setFailedSrc(imageUrl)}
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center px-0.5 text-center text-[11px] font-semibold leading-tight sm:text-xs">
            {name}
          </span>
        )}
      </span>
    </span>
  );

  if (!href) return card;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={name}
      className="inline-flex rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cta focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      {card}
    </a>
  );
}
