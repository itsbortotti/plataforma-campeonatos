import { LEAGUE_LOGO_SRC } from "@/lib/brand";

export type StoreKind = "jersey" | "jacket" | "cap" | "bottle";

export type StoreScope = {
  id: string | null;
  name: string;
  shortName: string;
  primaryColor: string;
  secondaryColor: string;
  logoUrl: string | null;
};

export type StoreProduct = {
  id: string;
  teamId: string | null;
  kind: StoreKind;
  name: string;
  description: string;
  priceFrom: string | null;
  externalUrl: string | null;
  active: boolean;
  sortOrder: number;
};

export type StoreCatalog = {
  league: StoreScope;
  teams: StoreScope[];
  products: StoreProduct[];
};

export type AdminStoreProduct = StoreProduct & {
  interestCount: number;
  updatedAt: string;
  scopeName: string;
};

export type StoreInterestRow = {
  id: string;
  createdAt: string;
  buyerName: string;
  phone: string;
  teamName: string | null;
  productLabel: string;
  size: string | null;
  customName: string | null;
  customNumber: string | null;
};

export type StoreAdminData = {
  league: StoreScope;
  teams: StoreScope[];
  products: AdminStoreProduct[];
  interests: StoreInterestRow[];
};

export const STORE_KIND_LABEL: Record<StoreKind, string> = {
  jersey: "Camisa",
  jacket: "Agasalho",
  cap: "Boné",
  bottle: "Garrafa",
};

export const STORE_SIZES = ["PP", "P", "M", "G", "GG", "XG", "Único"] as const;

/** Escudo da liga quando o campeonato ainda não tem logo. Mesmo arquivo de LEAGUE_LOGO_SRC. */
export const LEAGUE_CREST_FALLBACK = LEAGUE_LOGO_SRC;

export function formatBrlFrom(priceFrom: string | null): string | null {
  if (!priceFrom) return null;
  const value = Number(priceFrom);
  if (!Number.isFinite(value)) return null;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value);
}

export function formatInterestDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
