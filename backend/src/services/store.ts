import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../core/prisma.js";
import { writeAudit } from "./audit.js";
import {
  LEAGUE_STORE,
  StoreError,
  moneyToString,
  missingStoreProducts,
  parseProductPatch,
  validateInterest,
  interestsToCsv,
  type InterestCsvRow,
  type StoreKind,
} from "./store-catalog.js";
import { LEAGUE_LOGO_SRC } from "../brand.js";

const LEAGUE_WHERE = {
  OR: [
    { slug: { equals: "sfl", mode: "insensitive" as const } },
    { name: { contains: "S.F.L", mode: "insensitive" as const } },
    { name: { contains: "SFL", mode: "insensitive" as const } },
  ],
};

export async function ensureStoreCatalog() {
  const teams = await prisma.team.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const existing = await prisma.storeProduct.findMany({
    select: { teamKey: true, kind: true },
  });
  const missing = missingStoreProducts(teams, existing);
  if (missing.length === 0) return;
  await prisma.storeProduct.createMany({
    data: missing.map((seed) => ({
      teamId: seed.teamId,
      teamKey: seed.teamKey,
      kind: seed.kind,
      name: seed.name,
      description: seed.description,
      sortOrder: seed.sortOrder,
      active: true,
      updatedAt: new Date(),
    })),
    skipDuplicates: true,
  });
}

function productLabel(name: string, teamName: string | null) {
  return `${name} · ${teamName ?? LEAGUE_STORE.name}`;
}

async function leagueLogoUrl() {
  const competition = await prisma.competition.findFirst({
    where: LEAGUE_WHERE,
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    select: { logoUrl: true },
  });
  return competition?.logoUrl?.trim() || LEAGUE_LOGO_SRC;
}

export async function getPublicStore() {
  await ensureStoreCatalog();
  const [teams, products, logoUrl] = await Promise.all([
    prisma.team.findMany({ orderBy: { name: "asc" } }),
    prisma.storeProduct.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    leagueLogoUrl(),
  ]);
  return {
    league: { id: null, ...LEAGUE_STORE, logoUrl },
    teams: teams.map((team) => ({
      id: team.id,
      slug: team.slug,
      name: team.name,
      shortName: team.shortName,
      primaryColor: team.primaryColor,
      secondaryColor: team.secondaryColor,
      logoUrl: team.logoUrl,
    })),
    products: products.map((product) => ({
      id: product.id,
      teamId: product.teamId,
      kind: product.kind as StoreKind,
      name: product.name,
      description: product.description,
      priceFrom: moneyToString(product.priceFrom),
      externalUrl: product.externalUrl,
      active: product.active,
      sortOrder: product.sortOrder,
    })),
  };
}

export async function getAdminStore() {
  await ensureStoreCatalog();
  const [teams, products, interests, logoUrl] = await Promise.all([
    prisma.team.findMany({ orderBy: { name: "asc" } }),
    prisma.storeProduct.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        team: { select: { name: true } },
        _count: { select: { interests: true } },
      },
    }),
    prisma.storeInterest.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        team: { select: { name: true } },
        product: {
          select: { name: true, team: { select: { name: true } } },
        },
      },
    }),
    leagueLogoUrl(),
  ]);

  return {
    league: { id: null, ...LEAGUE_STORE, logoUrl },
    teams: teams.map((team) => ({
      id: team.id,
      slug: team.slug,
      name: team.name,
      shortName: team.shortName,
      primaryColor: team.primaryColor,
      secondaryColor: team.secondaryColor,
      logoUrl: team.logoUrl,
    })),
    products: products.map((product) => ({
      id: product.id,
      teamId: product.teamId,
      kind: product.kind as StoreKind,
      name: product.name,
      description: product.description,
      priceFrom: moneyToString(product.priceFrom),
      externalUrl: product.externalUrl,
      active: product.active,
      sortOrder: product.sortOrder,
      interestCount: product._count.interests,
      updatedAt: product.updatedAt.toISOString(),
      scopeName: product.team?.name ?? LEAGUE_STORE.name,
    })),
    interests: interests.map((row) => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      buyerName: row.buyerName,
      phone: row.phone,
      teamName: row.team?.name ?? null,
      productLabel: productLabel(row.product.name, row.product.team?.name ?? null),
      size: row.size,
      customName: row.customName,
      customNumber: row.customNumber,
    })),
  };
}

export async function updateStoreProduct(
  id: string,
  body: unknown,
  admin: { id: string; email: string },
) {
  const patch = parseProductPatch(body);
  try {
    const product = await prisma.storeProduct.update({
      where: { id },
      data: {
        name: patch.name,
        description: patch.description,
        priceFrom: patch.priceFrom,
        externalUrl: patch.externalUrl,
        active: patch.active,
        sortOrder: patch.sortOrder,
      },
    });
    await writeAudit({
      userId: admin.id,
      userEmail: admin.email,
      action: "update",
      entityType: "store_product",
      entityId: product.id,
      description: `Atualizou ${product.name} na loja`,
      details: {
        active: patch.active,
        sortOrder: patch.sortOrder,
        hasPrice: patch.priceFrom != null,
        hasLink: patch.externalUrl != null,
      },
    });
    return { ok: true as const };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new StoreError(404, "Produto não encontrado.");
    }
    throw error;
  }
}

export async function createStoreInterest(body: unknown) {
  if (!body || typeof body !== "object") {
    throw new StoreError(400, "Dados inválidos.");
  }
  const raw = body as Record<string, unknown>;
  const productId = typeof raw.productId === "string" ? raw.productId : "";
  if (!z.string().uuid().safeParse(productId).success) {
    throw new StoreError(400, "Escolha um produto da vitrine.");
  }
  const product = await prisma.storeProduct.findUnique({ where: { id: productId } });
  if (!product) {
    throw new StoreError(404, "Produto não encontrado.");
  }
  const teams = product.teamId
    ? []
    : await prisma.team.findMany({ select: { id: true } });
  const draft = validateInterest({
    buyerName: raw.buyerName,
    phone: raw.phone,
    size: raw.size,
    customName: raw.customName,
    customNumber: raw.customNumber,
    teamId: raw.teamId,
    productTeamId: product.teamId,
    teamIds: teams.map((team) => team.id),
    productActive: product.active,
    productHasLink: Boolean(product.externalUrl),
    kind: product.kind,
  });
  await prisma.storeInterest.create({
    data: {
      productId: product.id,
      teamId: draft.teamId,
      buyerName: draft.buyerName,
      phone: draft.phone,
      size: draft.size,
      customName: draft.customName,
      customNumber: draft.customNumber,
    },
  });
  return { ok: true as const };
}

export async function exportStoreInterestsCsv() {
  const rows = await prisma.storeInterest.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      team: { select: { name: true } },
      product: { select: { name: true, team: { select: { name: true } } } },
    },
  });
  const csvRows: InterestCsvRow[] = rows.map((row) => ({
    createdAt: row.createdAt,
    buyerName: row.buyerName,
    phone: row.phone,
    teamName: row.team?.name ?? null,
    productLabel: productLabel(row.product.name, row.product.team?.name ?? null),
    size: row.size,
    customName: row.customName,
    customNumber: row.customNumber,
  }));
  return interestsToCsv(csvRows);
}
