/** Fallbacks da marca — usados se a API ainda não tiver settings. */
export const SYSTEM_NAME = "SFL";
export const SYSTEM_TAGLINE = "Plataforma de campeonatos";
export const SYSTEM_DESCRIPTION =
  "Hub de campeonatos: classificação, calendário, elencos e estatísticas.";
/**
 * Marca provisória do Campeonato S.F.L (votação em 01/12).
 *
 * O arquivo canônico é `public/brand/campeonato-sfl.png`.
 * Para trocar a marca, substitua esse PNG e rode
 * `python3 frontend/scripts/build-league-brand.py`.
 * Os caminhos abaixo não mudam: header, login, admin, jogador,
 * loja, favicon, ícones e Open Graph leem daqui.
 */
export const LEAGUE_LOGO_ALT = "Campeonato S.F.L";
export const LEAGUE_LOGO_SRC = "/brand/campeonato-sfl.png";
export const LEAGUE_OG_IMAGE = "/brand/og.png";
export const LEAGUE_APPLE_TOUCH_ICON = "/brand/apple-touch-icon.png";
export const LEAGUE_ICON_192 = "/icons/icon-192x192.png";
export const LEAGUE_ICON_512 = "/icons/icon-512x512.png";

/** Chrome do site quando as configurações não têm um logo próprio. */
export const SYSTEM_LOGO_SRC = LEAGUE_LOGO_SRC;
export const SYSTEM_MASTER_LABEL = "Master";
/** Emblema do campeonato S.F.L. Mesmo arquivo da marca provisória. */
export const COMPETITION_SFL_LOGO_SRC = LEAGUE_LOGO_SRC;

/** Logos antigos que deixaram de ser a marca. Caem no arquivo canônico. */
const RETIRED_BUILTIN_LOGOS = new Set([
  "/images/system-logo.svg",
  "/images/logo.png",
]);

export type SponsorBrand = {
  id: string;
  name: string;
  imageUrl: string;
  linkUrl: string | null;
};

export type SystemBrand = {
  siteName: string;
  tagline: string;
  description: string | null;
  logoUrl: string | null;
  supportEmail: string | null;
  footerText: string | null;
  masterLabel: string;
  sponsors: SponsorBrand[];
};

/** Fallback visual enquanto não há patrocinadores cadastrados. */
export const DEFAULT_SPONSORS: SponsorBrand[] = [
  {
    id: "docinho",
    name: "Sr. e Sra. Docinho",
    imageUrl: "/patrocinadores/docinho.png",
    linkUrl: null,
  },
  {
    id: "l3ms",
    name: "L3M'S",
    imageUrl: "/patrocinadores/l3ms.jpeg",
    linkUrl: null,
  },
  {
    id: "wsbc",
    name: "WSBC",
    imageUrl: "/patrocinadores/wsbc.png",
    linkUrl: null,
  },
  {
    id: "altivon",
    name: "Altivon",
    imageUrl: "/patrocinadores/altivon.png",
    linkUrl: "https://www.altivon.com.br",
  },
  {
    id: "garageflow",
    name: "GarageFlow",
    imageUrl: "/patrocinadores/garageflow.png",
    linkUrl: "https://garageflow.altivon.com.br",
  },
  {
    id: "operatta",
    name: "Operatta",
    imageUrl: "/patrocinadores/operatta.png",
    linkUrl: "https://chatflow-web.onrender.com",
  },
];

export const DEFAULT_BRAND: SystemBrand = {
  siteName: SYSTEM_NAME,
  tagline: SYSTEM_TAGLINE,
  description: SYSTEM_DESCRIPTION,
  logoUrl: null,
  supportEmail: null,
  footerText: null,
  masterLabel: SYSTEM_MASTER_LABEL,
  sponsors: DEFAULT_SPONSORS,
};

export function resolveLogoSrc(brand: Pick<SystemBrand, "logoUrl">) {
  const custom = brand.logoUrl?.trim() ?? "";
  if (!custom || RETIRED_BUILTIN_LOGOS.has(custom)) return LEAGUE_LOGO_SRC;
  return custom;
}

export function resolveSponsors(brand: Pick<SystemBrand, "sponsors">) {
  return brand.sponsors?.length ? brand.sponsors : DEFAULT_SPONSORS;
}
