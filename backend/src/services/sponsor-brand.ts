export type SponsorCardBackground = "light" | "dark";

export type SponsorDto = {
  id: string;
  name: string;
  imageUrl: string;
  linkUrl: string | null;
  /** Claro é o padrão. Escuro só para logos claros (texto branco). */
  cardBackground: SponsorCardBackground;
};

/** Patrocinadores iniciais do site (assets em frontend/public/patrocinadores). */
export const DEFAULT_SPONSORS: SponsorDto[] = [
  {
    id: "docinho",
    name: "Sr. e Sra. Docinho",
    imageUrl: "/patrocinadores/docinho.png",
    linkUrl: null,
    cardBackground: "light",
  },
  {
    id: "pelo-nobre",
    name: "Pelo Nobre Pet Spa",
    imageUrl: "/patrocinadores/pelo-nobre.jpeg",
    linkUrl: null,
    // Dourado sobre fundo escuro: some num cartão claro.
    cardBackground: "dark",
  },
  {
    id: "l3ms",
    name: "L3M'S",
    imageUrl: "/patrocinadores/l3ms.jpeg",
    linkUrl: null,
    cardBackground: "light",
  },
  {
    id: "altivon",
    name: "Altivon",
    imageUrl: "/patrocinadores/altivon.png",
    linkUrl: "https://www.altivon.com.br",
    // Wordmark cinza claro sobre transparência: some no cartão branco.
    cardBackground: "dark",
  },
  {
    id: "garageflow",
    name: "GarageFlow",
    imageUrl: "/patrocinadores/garageflow.png",
    linkUrl: "https://garageflow.altivon.com.br",
    cardBackground: "light",
  },
  {
    id: "operatta",
    name: "Operatta",
    imageUrl: "/patrocinadores/operatta.png",
    linkUrl: "https://chatflow-web.onrender.com",
    cardBackground: "light",
  },
];

const DEFAULT_CARD_BY_ID = new Map(
  DEFAULT_SPONSORS.map((sponsor) => [sponsor.id, sponsor.cardBackground]),
);

/** Aceita caminho do site (`/…`) ou URL http(s) sem credencial. */
export function sanitizeSponsorImage(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return trimmed;
  } catch {
    return null;
  }
}

/** Aceita só http(s) sem usuário/senha. Qualquer outro valor vira null. */
export function sanitizeSponsorLink(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return trimmed;
  } catch {
    return null;
  }
}

export function sponsorCardBackground(
  id: string,
  raw: unknown,
): SponsorCardBackground {
  if (raw === "light" || raw === "dark") return raw;
  return DEFAULT_CARD_BY_ID.get(id) ?? "light";
}

export function parseSponsors(raw: unknown): SponsorDto[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const o = item as Record<string, unknown>;
      const name = typeof o.name === "string" ? o.name.trim() : "";
      const imageUrl = sanitizeSponsorImage(o.imageUrl);
      if (!name || !imageUrl || name.length > 80) {
        return null;
      }
      const id =
        typeof o.id === "string" && o.id.trim()
          ? o.id.trim().slice(0, 80)
          : crypto.randomUUID();
      return {
        id,
        name,
        imageUrl,
        linkUrl: sanitizeSponsorLink(o.linkUrl),
        cardBackground: sponsorCardBackground(id, o.cardBackground),
      };
    })
    .filter((sponsor): sponsor is SponsorDto => Boolean(sponsor));
}
