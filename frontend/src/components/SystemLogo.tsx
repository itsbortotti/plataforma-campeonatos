"use client";

import Image from "next/image";
import { useBrandLogoSrc } from "@/components/BrandProvider";
import { LEAGUE_LOGO_ALT } from "@/lib/brand";
import { cn } from "@/lib/utils";

type Props = {
  size?: number;
  className?: string;
  /** Aceito por compatibilidade com callers que usavam next/image. */
  priority?: boolean;
};

export function SystemLogo({ size = 36, className, priority = false }: Props) {
  const src = useBrandLogoSrc();
  const localRaster =
    src.startsWith("/") && !src.startsWith("//") && !src.endsWith(".svg");

  return (
    <Image
      src={src}
      alt={LEAGUE_LOGO_ALT}
      width={size}
      height={size}
      priority={priority}
      unoptimized={!localRaster}
      className={cn("shrink-0 rounded-xl object-contain", className)}
    />
  );
}
