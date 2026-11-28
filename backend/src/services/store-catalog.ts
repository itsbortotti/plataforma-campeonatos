/**
 * Regras da loja que não falam com o banco: catálogo padrão,
 * preço, link da WĒV, interesse e CSV.
 * O preço "a partir de" nasce vazio. Nada aqui inventa valor.
 */

export const STORE_KINDS = ["jersey", "jacket", "cap", "bottle"] as const;
export type StoreKind = (typeof STORE_KINDS)[number];

export const LEAGUE_STORE = {
  name: "Liga S.F.L",
  shortName: "SFL",
  /** Mesma cor da barra da marca (--brand-bar). */
  primaryColor: "#1C2F68",
  secondaryColor: "#FFFFFF",
} as const;

export class StoreError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "StoreError";
    this.statusCode = statusCode;
  }
}

export type CatalogSeed = {
  teamId: string | null;
  teamKey: string;
  kind: StoreKind;
  name: string;
  description: string;
  sortOrder: number;
};

const KIND_COPY: Record<StoreKind, { name: string; detail: string; sortOrder: number }> = {
  jersey: {
    name: "Camisa de jogo",
    detail: "com nome e número personalizados",
    sortOrder: 0,
  },
  jacket: { name: "Agasalho", detail: "", sortOrder: 1 },
  cap: { name: "Boné", detail: "", sortOrder: 2 },
  bottle: { name: "Garrafa", detail: "", sortOrder: 3 },
};

export function storeProductSeeds(scope: {
  teamId: string | null;
  teamName: string | null;
}): CatalogSeed[] {
  const posse = scope.teamName ? `do time ${scope.teamName}` : "da Liga S.F.L";
  return STORE_KINDS.map((kind) => {
    const copy = KIND_COPY[kind];
    const description = copy.detail
      ? `${copy.name} ${posse}, ${copy.detail}.`
      : `${copy.name} ${posse}.`;
    return {
      teamId: scope.teamId,
      teamKey: scope.teamId ?? "",
      kind,
      name: copy.name,
      description,
      sortOrder: copy.sortOrder,
    };
  });
}

export function missingStoreProducts(
  teams: Array<{ id: string; name: string }>,
  existing: Array<{ teamKey: string; kind: string }>,
): CatalogSeed[] {
  const have = new Set(existing.map((row) => `${row.teamKey}:${row.kind}`));
  const scopes = [
    { teamId: null as string | null, teamName: null as string | null },
    ...teams.map((team) => ({ teamId: team.id, teamName: team.name })),
  ];
  return scopes.flatMap((scope) =>
    storeProductSeeds(scope).filter((seed) => !have.has(`${seed.teamKey}:${seed.kind}`)),
  );
}

export function parsePriceFrom(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0 || value > 99999.99) {
      throw new StoreError(400, "O preço a partir de é inválido.");
    }
    return value.toFixed(2);
  }
  if (typeof value !== "string") {
    throw new StoreError(400, "O preço a partir de é inválido.");
  }
  const trimmed = value.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (!trimmed) return null;
  if (!/^\d{1,5}([.,]\d{1,2})?$/.test(trimmed)) {
    throw new StoreError(400, "Use um preço como 89,90 ou deixe vazio.");
  }
  const amount = Number(trimmed.replace(",", "."));
  if (amount > 99999.99) {
    throw new StoreError(400, "O preço a partir de é alto demais.");
  }
  return amount.toFixed(2);
}

export function parseExternalUrl(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== "string") {
    throw new StoreError(400, "O link de compra é inválido.");
  }
  const url = value.trim();
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new StoreError(400, "Cole um link completo, começando com https://.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new StoreError(400, "O link de compra precisa começar com https://.");
  }
  if (url.length > 500) {
    throw new StoreError(400, "O link de compra está longo demais.");
  }
  return url;
}

export type ProductPatch = {
  name: string;
  description: string;
  priceFrom: string | null;
  externalUrl: string | null;
  active: boolean;
  sortOrder: number;
};

function asRecord(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object") {
    throw new StoreError(400, "Dados inválidos.");
  }
  return body as Record<string, unknown>;
}

function cleanLine(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim();
}

export function parseProductPatch(body: unknown): ProductPatch {
  const raw = asRecord(body);
  const name = cleanLine(raw.name);
  const description = cleanLine(raw.description);
  if (name.length < 2 || name.length > 80) {
    throw new StoreError(400, "O nome do produto precisa ter entre 2 e 80 caracteres.");
  }
  if (description.length < 2 || description.length > 400) {
    throw new StoreError(400, "A descrição precisa ter entre 2 e 400 caracteres.");
  }
  if (typeof raw.active !== "boolean") {
    throw new StoreError(400, "Diga se o produto fica ativo.");
  }
  const order = typeof raw.sortOrder === "number" ? raw.sortOrder : Number(raw.sortOrder);
  if (!Number.isInteger(order) || order < 0 || order > 999) {
    throw new StoreError(400, "A ordem é um número de 0 a 999.");
  }
  return {
    name,
    description,
    priceFrom: parsePriceFrom(raw.priceFrom),
    externalUrl: parseExternalUrl(raw.externalUrl),
    active: raw.active,
    sortOrder: order,
  };
}

const SHIRT_NAME = /^[\p{L}\p{N} .'-]{2,16}$/u;

export type InterestDraft = {
  productId: string;
  teamId: string | null;
  buyerName: string;
  phone: string;
  size: string | null;
  customName: string | null;
  customNumber: string | null;
};

export function validateInterest(input: {
  buyerName: unknown;
  phone: unknown;
  size: unknown;
  customName: unknown;
  customNumber: unknown;
  teamId: unknown;
  productTeamId: string | null;
  teamIds: string[];
  productActive: boolean;
  productHasLink: boolean;
  kind: StoreKind;
}): InterestDraft {
  if (!input.productActive) {
    throw new StoreError(400, "Este produto ainda não está recebendo pedidos.");
  }
  if (input.productHasLink) {
    throw new StoreError(400, "Este produto já abre a loja da WĒV.");
  }

  const buyerName = cleanLine(input.buyerName);
  if (buyerName.length < 2 || buyerName.length > 80) {
    throw new StoreError(400, "Diga seu nome.");
  }

  if (typeof input.phone !== "string") {
    throw new StoreError(400, "Informe um telefone com DDD.");
  }
  const phone = input.phone.trim();
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 13 || phone.length > 30) {
    throw new StoreError(400, "Informe um telefone com DDD.");
  }

  const size = cleanLine(input.size);
  if (size.length > 16) {
    throw new StoreError(400, "O tamanho está longo demais.");
  }
  const needsSize = input.kind === "jersey" || input.kind === "jacket";
  if (needsSize && !size) {
    throw new StoreError(400, "Escolha o tamanho.");
  }

  const customName = cleanLine(input.customName);
  const customNumber = cleanLine(input.customNumber);
  if (input.kind === "jersey") {
    if (!SHIRT_NAME.test(customName)) {
      throw new StoreError(400, "Diga o nome na camisa (até 16 caracteres).");
    }
    if (!/^\d{1,2}$/.test(customNumber)) {
      throw new StoreError(400, "O número da camisa vai de 0 a 99.");
    }
  } else if (customName && !SHIRT_NAME.test(customName)) {
    throw new StoreError(400, "Use só letras e números no nome da peça.");
  } else if (customNumber && !/^\d{1,2}$/.test(customNumber)) {
    throw new StoreError(400, "O número da peça vai de 0 a 99.");
  }

  let teamId: string | null;
  if (input.productTeamId) {
    teamId = input.productTeamId;
  } else {
    const requested = typeof input.teamId === "string" ? input.teamId.trim() : "";
    if (!requested) {
      if (input.teamIds.length > 0) {
        throw new StoreError(400, "Escolha o time.");
      }
      teamId = null;
    } else if (!input.teamIds.includes(requested)) {
      throw new StoreError(400, "Escolha um time da liga.");
    } else {
      teamId = requested;
    }
  }

  return {
    productId: "",
    teamId,
    buyerName,
    phone,
    size: size || null,
    customName: input.kind === "jersey" || customName ? customName || null : null,
    customNumber: input.kind === "jersey" || customNumber ? customNumber || null : null,
  };
}

export type InterestCsvRow = {
  createdAt: Date;
  buyerName: string;
  phone: string;
  teamName: string | null;
  productLabel: string;
  size: string | null;
  customName: string | null;
  customNumber: string | null;
};

function csvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  if (/[";\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

const CSV_DATE = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function interestsToCsv(rows: InterestCsvRow[]): string {
  const header = [
    "Data",
    "Nome",
    "Telefone",
    "Time",
    "Produto",
    "Tamanho",
    "Nome na peça",
    "Número",
  ];
  const lines = rows.map((row) =>
    [
      CSV_DATE.format(row.createdAt),
      row.buyerName,
      row.phone,
      row.teamName ?? "",
      row.productLabel,
      row.size ?? "",
      row.customName ?? "",
      row.customNumber ?? "",
    ]
      .map(csvCell)
      .join(";"),
  );
  return `\uFEFF${[header.join(";"), ...lines].join("\r\n")}\r\n`;
}

export function createHitLimiter(max: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return function allow(key: string, now = Date.now()): boolean {
    const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
    if (recent.length >= max) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
}

/**
 * O pedido chega pelo rewrite do Next e pelo proxy do Render, então o IP
 * da conexão é o mesmo para todo mundo. A chave leva o telefone para um
 * visitante não esgotar o limite dos outros.
 */
export function interestRateLimitKey(ip: string, phone: unknown): string {
  const digits = typeof phone === "string" ? phone.replace(/\D/g, "") : "";
  return `${ip || "unknown"}\n${digits}`;
}

export function moneyToString(
  value: { toFixed(digits: number): string } | null,
): string | null {
  if (value == null) return null;
  return value.toFixed(2);
}
