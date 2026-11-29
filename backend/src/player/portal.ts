import type { BillingMethod as PrismaBillingMethod } from "@prisma/client";
import { config } from "../core/config.js";
import { prisma } from "../core/prisma.js";
import { savedCardFromTokenizeResponse } from "../billing/card.js";
import {
  centsToReais,
  chargeWriteFromPayment,
  deriveAccountStatus,
  isStorePaymentReference,
  isValidCpf,
  monthStatusOf,
  onlyDigits,
  saoPauloDate,
  storePaymentReference,
  currentMonthKey,
  type ChargeStatus,
} from "../billing/domain.js";
import { AsaasApiError } from "../billing/asaas-client.js";
import { ensureBillingCustomer } from "../billing/service.js";
import { createPrismaBillingRepository } from "../billing/prisma-repo.js";
import { loadBoard } from "../community/service.js";
import { monthLabel } from "../community/ranking.js";
import { isCollectibleAsaasPayment } from "../billing/month-plan.js";
import { nationalMobileDigits, normalizeBrazilMobile } from "../services/phone.js";
import { requirePlayerName } from "../services/player-contact.js";
import {
  hashAccessToken,
  hashLoginCode,
  loginCodeMatches,
  newAccessToken,
  playerAccessUrl,
  publicSiteOrigin,
  randomLoginCode,
  readOtpWebhookUrl,
} from "./codes.js";
import { sendLoginCode } from "./messages.js";

const CODE_TTL_MS = 10 * 60 * 1000;
const LINK_TTL_MS = 48 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;

export class PlayerPortalError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "PlayerPortalError";
    this.statusCode = statusCode;
  }
}

const OFF_MESSAGE =
  "O envio automático está desligado. Peça ao admin da liga um link de acesso.";
const SENT_MESSAGE =
  "Se este celular estiver cadastrado, enviamos um código de 6 dígitos.";
const BAD_CODE = "Código incorreto ou vencido.";
const BAD_LINK = "Link inválido ou já usado.";

export async function startPhoneLogin(phoneRaw: string) {
  const phone = normalizeBrazilMobile(phoneRaw);
  if (!phone) {
    throw new PlayerPortalError(400, "Informe um celular válido, com DDD.");
  }
  const webhook = readOtpWebhookUrl();
  if (!webhook) return { delivery: "disabled" as const, message: OFF_MESSAGE };

  const player = await prisma.player.findUnique({
    where: { phone },
    select: { id: true, name: true, isActive: true },
  });
  if (!player?.isActive) return { delivery: "sent" as const, message: SENT_MESSAGE };

  const code = randomLoginCode();
  const codeHash = hashLoginCode(config.jwtSecret, phone, code);
  const now = new Date();
  await prisma.playerLoginCode.updateMany({
    where: { phone, consumedAt: null },
    data: { consumedAt: now },
  });
  await prisma.playerLoginCode.create({
    data: {
      phone,
      codeHash,
      expiresAt: new Date(now.getTime() + CODE_TTL_MS),
    },
  });
  try {
    await sendLoginCode({ phone, code, name: player.name });
  } catch {
    await prisma.playerLoginCode.updateMany({
      where: { phone, codeHash, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    throw new PlayerPortalError(
      503,
      "Não foi possível enviar o código. Peça um link ao admin.",
    );
  }
  return { delivery: "sent" as const, message: SENT_MESSAGE };
}

export async function verifyPhoneLogin(phoneRaw: string, codeRaw: string) {
  const phone = normalizeBrazilMobile(phoneRaw);
  const code = codeRaw.trim();
  if (!phone || !/^\d{6}$/.test(code)) {
    throw new PlayerPortalError(401, BAD_CODE);
  }
  const player = await prisma.player.findUnique({
    where: { phone },
    select: { id: true, isActive: true },
  });
  const row = await prisma.playerLoginCode.findFirst({
    where: { phone, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });
  const now = new Date();
  if (!player?.isActive || !row || row.expiresAt < now || row.attempts >= MAX_ATTEMPTS) {
    throw new PlayerPortalError(401, BAD_CODE);
  }
  if (!loginCodeMatches(config.jwtSecret, phone, code, row.codeHash)) {
    const attempts = row.attempts + 1;
    await prisma.playerLoginCode.update({
      where: { id: row.id },
      data: {
        attempts,
        consumedAt: attempts >= MAX_ATTEMPTS ? now : null,
      },
    });
    throw new PlayerPortalError(401, BAD_CODE);
  }
  await prisma.playerLoginCode.update({
    where: { id: row.id },
    data: { consumedAt: now },
  });
  return player.id;
}

export async function consumeAccessLink(rawToken: string) {
  const raw = rawToken.trim();
  if (raw.length < 20 || raw.length > 200) {
    throw new PlayerPortalError(401, BAD_LINK);
  }
  const link = await prisma.playerAccessLink.findUnique({
    where: { tokenHash: hashAccessToken(raw) },
  });
  const now = new Date();
  if (!link || link.usedAt || link.expiresAt < now) {
    throw new PlayerPortalError(401, BAD_LINK);
  }
  const player = await prisma.player.findUnique({
    where: { id: link.playerId },
    select: { id: true, isActive: true, registrationStatus: true },
  });
  if (!player?.isActive) throw new PlayerPortalError(401, BAD_LINK);
  if (player.registrationStatus !== "approved") {
    throw new PlayerPortalError(403, "Seu cadastro está aguardando aprovação do admin.");
  }
  await prisma.playerAccessLink.update({
    where: { id: link.id },
    data: { usedAt: now },
  });
  return player.id;
}

export async function createPlayerAccessLink(playerId: string, adminId: string) {
  const player = await prisma.player.findUnique({
    where: { id: playerId },
    select: { id: true, phone: true, isActive: true },
  });
  if (!player || !player.isActive) {
    throw new PlayerPortalError(404, "Jogador não encontrado.");
  }
  if (!normalizeBrazilMobile(player.phone)) {
    throw new PlayerPortalError(
      400,
      "Cadastre o celular do jogador antes de gerar o link.",
    );
  }
  const now = new Date();
  await prisma.playerAccessLink.updateMany({
    where: { playerId: player.id, usedAt: null },
    data: { usedAt: now },
  });
  const token = newAccessToken();
  const expiresAt = new Date(now.getTime() + LINK_TTL_MS);
  await prisma.playerAccessLink.create({
    data: {
      playerId: player.id,
      tokenHash: token.hash,
      expiresAt,
      createdById: adminId,
    },
  });
  return {
    url: playerAccessUrl(publicSiteOrigin(), token.raw),
    expiresAt: expiresAt.toISOString(),
  };
}

function paymentView(billing: {
  billingType: string | null;
  autoChargeCard: boolean;
  cardLast4: string | null;
  cardBrand: string | null;
  creditCardToken: string | null;
  cpf: string | null;
} | null) {
  return {
    method: billing?.billingType ?? null,
    autoChargeCard: Boolean(billing?.autoChargeCard),
    cardLast4: billing?.cardLast4 ?? null,
    cardBrand: billing?.cardBrand ?? null,
    hasCard: Boolean(billing?.creditCardToken),
    cpf: billing?.cpf ?? null,
  };
}

export async function getPlayerProfile(playerId: string) {
  const player = await prisma.player.findUnique({
    where: { id: playerId },
    select: {
      id: true,
      name: true,
      nickname: true,
      phone: true,
      email: true,
      cpf: true,
      feeType: true,
      billing: {
        select: {
          billingType: true,
          autoChargeCard: true,
          cardLast4: true,
          cardBrand: true,
          creditCardToken: true,
          cpf: true,
        },
      },
    },
  });
  if (!player) throw new PlayerPortalError(404, "Jogador não encontrado.");
  return {
    id: player.id,
    name: player.name,
    nickname: player.nickname,
    phone: player.phone,
    email: player.email,
    feeType: player.feeType,
    ...paymentView(player.billing),
    cpf: player.billing?.cpf || player.cpf,
  };
}

export async function updatePlayerProfile(
  playerId: string,
  input: { name?: string; phone?: string; email?: string | null; cpf?: string | null },
) {
  const data: { name?: string; phone?: string; email?: string | null; cpf?: string | null } = {};
  let nextCpf: string | null | undefined;
  if (input.name !== undefined) data.name = requirePlayerName(input.name);
  if (input.phone !== undefined) {
    const phone = normalizeBrazilMobile(input.phone);
    const current = await prisma.player.findUnique({
      where: { id: playerId },
      select: { phone: true },
    });
    if (!phone || phone !== current?.phone) {
      throw new PlayerPortalError(
        400,
        "O celular é o login. Só o admin da liga pode trocar.",
      );
    }
  }
  if (input.email !== undefined) {
    const email = input.email?.trim().toLowerCase() ?? "";
    if (!email) {
      throw new PlayerPortalError(400, "O e-mail é o login. Para trocar, fale com o admin.");
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new PlayerPortalError(400, "E-mail inválido.");
    } else data.email = email;
  }
  if (input.cpf !== undefined) {
    const digits = input.cpf ? onlyDigits(input.cpf) : "";
    if (digits && !isValidCpf(digits)) {
      throw new PlayerPortalError(400, "CPF inválido.");
    }
    nextCpf = digits || null;
    if (nextCpf) {
      const [otherPlayer, otherBilling] = await Promise.all([
        prisma.player.findFirst({
          where: { cpf: nextCpf, NOT: { id: playerId } },
          select: { id: true },
        }),
        prisma.playerBilling.findFirst({
          where: { cpf: nextCpf, NOT: { playerId } },
          select: { id: true },
        }),
      ]);
      if (otherPlayer || otherBilling) {
        throw new PlayerPortalError(409, "Este CPF já está cadastrado.");
      }
    }
    data.cpf = nextCpf;
  }
  try {
    await prisma.player.update({ where: { id: playerId }, data });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      const target = String((error as { meta?: { target?: unknown } }).meta?.target ?? "");
      if (target.includes("email")) throw new PlayerPortalError(409, "Este e-mail já está cadastrado.");
      if (target.includes("cpf")) throw new PlayerPortalError(409, "Este CPF já está cadastrado.");
      throw new PlayerPortalError(409, "Este celular já está em outro jogador.");
    }
    throw error;
  }
  if (nextCpf !== undefined) {
    await prisma.playerBilling.upsert({
      where: { playerId },
      create: { playerId, cpf: nextCpf },
      update: { cpf: nextCpf },
    });
  }
  return getPlayerProfile(playerId);
}

async function billingRow(playerId: string) {
  return prisma.playerBilling.findUnique({ where: { playerId } });
}

export async function savePlayerCard(
  playerId: string,
  input: {
    holderName: string;
    number: string;
    expiryMonth: string;
    expiryYear: string;
    ccv: string;
    cpf: string;
    email?: string | null;
    postalCode: string;
    addressNumber: string;
  },
  remoteIp: string,
) {
  const player = await prisma.player.findUnique({ where: { id: playerId } });
  if (!player) throw new PlayerPortalError(404, "Jogador não encontrado.");
  const cpf = onlyDigits(input.cpf);
  if (!isValidCpf(cpf)) {
    throw new PlayerPortalError(400, "Para cadastrar o cartão, informe o CPF.");
  }
  const email = (input.email || player.email || "").trim().toLowerCase();
  if (!email) {
    throw new PlayerPortalError(400, "Informe um e-mail para cadastrar o cartão.");
  }
  const phone = nationalMobileDigits(player.phone);
  if (!phone) {
    throw new PlayerPortalError(400, "Cadastre um celular antes do cartão.");
  }
  const number = onlyDigits(input.number);
  const ccv = onlyDigits(input.ccv);
  const month = input.expiryMonth.padStart(2, "0");
  const year = input.expiryYear.trim();
  if (number.length < 13 || number.length > 19 || ccv.length < 3 || ccv.length > 4) {
    throw new PlayerPortalError(400, "Confira o número, a validade e o CVV.");
  }
  if (!/^\d{2}$/.test(month) || !/^\d{4}$/.test(year)) {
    throw new PlayerPortalError(400, "Confira a validade do cartão.");
  }
  const postalCode = onlyDigits(input.postalCode);
  const addressNumber = input.addressNumber.trim();
  if (postalCode.length !== 8 || addressNumber.length < 1) {
    throw new PlayerPortalError(400, "Informe o CEP e o número do endereço.");
  }

  let billing = await prisma.playerBilling.upsert({
    where: { playerId },
    create: { playerId, cpf, mobilePhone: phone },
    update: { cpf, mobilePhone: phone },
  });
  if (email !== player.email) {
    await prisma.player.update({ where: { id: playerId }, data: { email } });
  }
  const ensured = await ensureBillingCustomer({
    playerId,
    name: player.name,
    email,
    cpf,
    mobilePhone: phone,
    customerId: billing.asaasCustomerId,
  });
  if (billing.asaasCustomerId !== ensured.customerId) {
    billing = await prisma.playerBilling.update({
      where: { id: billing.id },
      data: { asaasCustomerId: ensured.customerId },
    });
  }
  const tokenized = await ensured.client.tokenizeCreditCard({
    customer: ensured.customerId,
    creditCard: {
      holderName: input.holderName.trim().slice(0, 80),
      number,
      expiryMonth: month,
      expiryYear: year,
      ccv,
    },
    creditCardHolderInfo: {
      name: player.name.slice(0, 80),
      email,
      cpfCnpj: cpf,
      postalCode,
      addressNumber: addressNumber.slice(0, 20),
      phone,
    },
    remoteIp: remoteIp || "127.0.0.1",
  });
  const saved = savedCardFromTokenizeResponse(tokenized);
  if (!saved) {
    throw new PlayerPortalError(502, "O Asaas não confirmou o cartão.");
  }
  await prisma.playerBilling.update({
    where: { id: billing.id },
    data: {
      creditCardToken: saved.token,
      cardLast4: saved.last4,
      cardBrand: saved.brand || null,
      billingType: "CREDIT_CARD",
    },
  });
  return { last4: saved.last4, brand: saved.brand };
}

export async function choosePix(playerId: string) {
  await prisma.playerBilling.upsert({
    where: { playerId },
    create: { playerId, billingType: "PIX", autoChargeCard: false },
    update: { billingType: "PIX", autoChargeCard: false },
  });
  return getPlayerProfile(playerId);
}

export async function setAutoCharge(playerId: string, enabled: boolean) {
  const billing = await billingRow(playerId);
  if (enabled && !billing?.creditCardToken) {
    throw new PlayerPortalError(400, "Cadastre um cartão antes de ligar a mensalidade automática.");
  }
  await prisma.playerBilling.upsert({
    where: { playerId },
    create: { playerId, autoChargeCard: enabled, billingType: enabled ? "CREDIT_CARD" : undefined },
    update: {
      autoChargeCard: enabled,
      ...(enabled ? { billingType: "CREDIT_CARD" as PrismaBillingMethod } : {}),
    },
  });
  return getPlayerProfile(playerId);
}

function dateKey(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export async function listPlayerCharges(playerId: string) {
  const billing = await prisma.playerBilling.findUnique({
    where: { playerId },
    include: {
      charges: {
        where: { kind: "subscription" },
        orderBy: { dueDate: "desc" },
        take: 24,
      },
    },
  });
  const today = saoPauloDate();
  return {
    hasCard: Boolean(billing?.creditCardToken),
    charges: (billing?.charges ?? []).map((charge) => {
      const status = monthStatusOf(
        {
          status: charge.status as ChargeStatus,
          dueDate: dateKey(charge.dueDate),
          waived: Boolean(charge.waivedAt),
        },
        today,
      );
      return {
        id: charge.id,
        month: charge.referenceMonth,
        valueCents: charge.valueCents,
        dueDate: dateKey(charge.dueDate),
        status,
        invoiceUrl: charge.waivedAt ? null : charge.invoiceUrl,
        paidAt: charge.paidAt?.toISOString() ?? null,
        canPay:
          !charge.waivedAt &&
          (charge.status === "pending" || charge.status === "overdue") &&
          isCollectibleAsaasPayment(charge.asaasPaymentId),
      };
    }),
  };
}

export async function payPlayerCharge(
  playerId: string,
  chargeId: string,
  method: "PIX" | "CREDIT_CARD",
  remoteIp: string,
) {
  const charge = await prisma.billingCharge.findFirst({
    where: { id: chargeId, playerBilling: { playerId }, kind: "subscription" },
    include: { playerBilling: true },
  });
  if (!charge) throw new PlayerPortalError(404, "Cobrança não encontrada.");
  if (charge.waivedAt) throw new PlayerPortalError(400, "Esta mensalidade está isenta.");
  if (charge.status === "received" || charge.status === "confirmed") {
    throw new PlayerPortalError(400, "Esta mensalidade já está paga.");
  }
  if (!isCollectibleAsaasPayment(charge.asaasPaymentId)) {
    throw new PlayerPortalError(400, "Esta cobrança não está no Asaas. Fale com o admin.");
  }
  const owner = await prisma.player.findUnique({
    where: { id: playerId },
    select: { name: true, email: true },
  });
  const ensured = await ensureBillingCustomer({
    playerId,
    name: owner?.name || "Jogador",
    email: owner?.email ?? null,
    cpf: charge.playerBilling.cpf && isValidCpf(charge.playerBilling.cpf) ? charge.playerBilling.cpf : "",
    mobilePhone: charge.playerBilling.mobilePhone,
    customerId: charge.playerBilling.asaasCustomerId,
  });
  if (method === "PIX") {
    let pix: { encodedImage: string | null; payload: string | null } = {
      encodedImage: null,
      payload: null,
    };
    try {
      const qr = await ensured.client.getPixQrCode(charge.asaasPaymentId);
      pix = {
        encodedImage: qr.encodedImage ?? null,
        payload: qr.payload ?? null,
      };
    } catch (error) {
      if (!(error instanceof AsaasApiError)) throw error;
    }
    return {
      method: "PIX" as const,
      invoiceUrl: charge.invoiceUrl,
      pix,
    };
  }
  if (!charge.playerBilling.creditCardToken) {
    throw new PlayerPortalError(400, "Cadastre um cartão para pagar assim.");
  }
  const payment = await ensured.client.payWithCreditCard(charge.asaasPaymentId, {
    creditCardToken: charge.playerBilling.creditCardToken,
    remoteIp: remoteIp || "127.0.0.1",
  });
  const today = saoPauloDate();
  const repo = createPrismaBillingRepository();
  await repo.upsertCharge(
    chargeWriteFromPayment({
      playerId,
      kind: "subscription",
      seasonId: null,
      payment,
      today,
    }),
  );
  const charges = await repo.listSubscriptionCharges(playerId);
  await repo.setAccountStatus(playerId, deriveAccountStatus(charges, today));
  return { method: "CREDIT_CARD" as const, status: payment.status ?? "PENDING" };
}

export async function playerMetrics(playerId: string) {
  const month = currentMonthKey();
  const [goals, assists, games, ratings, yellowCards, redCards, presenceMarks, board] =
    await Promise.all([
      prisma.matchEvent.count({
        where: { playerId, type: { in: ["goal", "penalty_goal"] } },
      }),
      prisma.matchEvent.count({ where: { assistPlayerId: playerId } }),
      prisma.matchLineup.count({
        where: { playerId, match: { status: { in: ["finished", "awarded"] } } },
      }),
      prisma.matchPlayerRating.aggregate({
        where: { playerId },
        _avg: { rating: true },
        _count: { rating: true },
      }),
      prisma.matchEvent.count({ where: { playerId, type: "yellow_card" } }),
      prisma.matchEvent.count({ where: { playerId, type: "red_card" } }),
      prisma.communityScoreEntry.count({
        where: { playerId, kind: "presence", reversedAt: null },
      }),
      loadBoard(month),
    ]);
  const row = board.ranking.find((item) => item.playerId === playerId) ?? null;
  const count = ratings._count.rating;
  return {
    goals,
    assists,
    games,
    averageRating: count > 0 && ratings._avg.rating != null ? Number(ratings._avg.rating.toFixed(2)) : null,
    ratingsCount: count,
    yellowCards,
    redCards,
    presenceMarks,
    community: {
      month,
      monthLabel: monthLabel(month),
      points: row?.points ?? 0,
      position: row?.position ?? null,
      tieBreakPoints: row?.tieBreakPoints ?? 0,
    },
  };
}

function samePhone(stored: string, e164: string | null): boolean {
  if (!e164) return false;
  const normalized = normalizeBrazilMobile(stored);
  if (normalized) return normalized === e164;
  const digits = stored.replace(/\D/g, "");
  const national = e164.slice(3);
  return digits.endsWith(national);
}

export async function listPlayerStore(playerId: string) {
  const player = await prisma.player.findUnique({
    where: { id: playerId },
    select: { id: true, phone: true, name: true },
  });
  if (!player) throw new PlayerPortalError(404, "Jogador não encontrado.");
  const [products, interests, orders] = await Promise.all([
    prisma.storeProduct.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { team: { select: { name: true } } },
    }),
    prisma.storeInterest.findMany({
      where: {
        OR: [
          { playerId },
          ...(player.phone
            ? [{ phone: { contains: player.phone.slice(3) } }]
            : []),
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { product: { select: { name: true } } },
    }),
    prisma.storeOrder.findMany({
      where: { playerId },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { product: { select: { name: true } } },
    }),
  ]);
  return {
    products: products.map((product) => ({
      id: product.id,
      name: product.name,
      description: product.description,
      teamName: product.team?.name ?? "Liga S.F.L",
      priceCents:
        product.priceFrom == null ? null : Math.round(Number(product.priceFrom.toString()) * 100),
      externalUrl: product.externalUrl,
      canBuyHere: product.priceFrom != null && !product.externalUrl,
    })),
    interests: interests
      .filter((interest) => interest.playerId === playerId || samePhone(interest.phone, player.phone))
      .map((interest) => ({
        id: interest.id,
        productName: interest.product.name,
        size: interest.size,
        customName: interest.customName,
        customNumber: interest.customNumber,
        createdAt: interest.createdAt.toISOString(),
      })),
    orders: orders.map((order) => ({
      id: order.id,
      productName: order.product.name,
      status: order.status,
      valueCents: order.valueCents,
      billingType: order.billingType,
      invoiceUrl: order.invoiceUrl,
      createdAt: order.createdAt.toISOString(),
      paidAt: order.paidAt?.toISOString() ?? null,
    })),
  };
}

export async function createPlayerStoreOrder(
  playerId: string,
  input: {
    productId: string;
    method: "PIX" | "CREDIT_CARD";
    size?: string | null;
    customName?: string | null;
    customNumber?: string | null;
  },
  remoteIp: string,
) {
  const player = await prisma.player.findUnique({ where: { id: playerId } });
  if (!player) throw new PlayerPortalError(404, "Jogador não encontrado.");
  const product = await prisma.storeProduct.findUnique({ where: { id: input.productId } });
  if (!product || !product.active) {
    throw new PlayerPortalError(404, "Produto não encontrado.");
  }
  if (product.externalUrl) {
    throw new PlayerPortalError(400, "Este produto abre a loja da WĒV.");
  }
  if (product.priceFrom == null) {
    throw new PlayerPortalError(400, "Este produto ainda não tem preço. Use Quero a minha.");
  }
  const valueCents = Math.round(Number(product.priceFrom.toString()) * 100);
  if (valueCents < 100) {
    throw new PlayerPortalError(400, "Preço do produto inválido.");
  }
  const phone = nationalMobileDigits(player.phone);
  if (!phone) throw new PlayerPortalError(400, "Cadastre um celular antes de comprar.");
  let billing = await prisma.playerBilling.findUnique({ where: { playerId } });
  if (input.method === "CREDIT_CARD" && !billing?.creditCardToken) {
    throw new PlayerPortalError(400, "Cadastre um cartão ou escolha Pix.");
  }
  const order = await prisma.storeOrder.create({
    data: {
      playerId,
      productId: product.id,
      valueCents,
      billingType: input.method,
      size: input.size?.trim() || null,
      customName: input.customName?.trim() || null,
      customNumber: input.customNumber?.trim() || null,
    },
  });
  if (!billing) {
    billing = await prisma.playerBilling.create({
      data: { playerId, mobilePhone: phone },
    });
  }
  const cpf = billing.cpf && isValidCpf(billing.cpf) ? billing.cpf : "";
  const ensured = await ensureBillingCustomer({
    playerId,
    name: player.name,
    email: player.email,
    cpf,
    mobilePhone: phone,
    customerId: billing.asaasCustomerId,
  });
  if (billing.asaasCustomerId !== ensured.customerId) {
    await prisma.playerBilling.update({
      where: { id: billing.id },
      data: { asaasCustomerId: ensured.customerId, mobilePhone: phone },
    });
  }
  const reference = storePaymentReference(order.id);
  if (!isStorePaymentReference(reference)) {
    throw new PlayerPortalError(500, "Não foi possível abrir a cobrança.");
  }
  try {
    const payment = await ensured.client.createPayment({
      customer: ensured.customerId,
      billingType: input.method,
      value: centsToReais(valueCents),
      dueDate: saoPauloDate(),
      description: `Loja SFL · ${product.name}`.slice(0, 140),
      externalReference: reference,
      ...(input.method === "CREDIT_CARD" && billing.creditCardToken
        ? { creditCardToken: billing.creditCardToken, remoteIp: remoteIp || "127.0.0.1" }
        : {}),
    });
    await prisma.storeOrder.update({
      where: { id: order.id },
      data: {
        asaasPaymentId: payment.id,
        invoiceUrl: payment.invoiceUrl ?? null,
        status:
          payment.status === "RECEIVED" || payment.status === "CONFIRMED" ? "paid" : "pending",
        paidAt:
          payment.status === "RECEIVED" || payment.status === "CONFIRMED" ? new Date() : null,
      },
    });
    let pix: { encodedImage: string | null; payload: string | null } | null = null;
    if (input.method === "PIX" && payment.id) {
      try {
        const qr = await ensured.client.getPixQrCode(payment.id);
        pix = { encodedImage: qr.encodedImage ?? null, payload: qr.payload ?? null };
      } catch (error) {
        if (!(error instanceof AsaasApiError)) throw error;
      }
    }
    return {
      orderId: order.id,
      invoiceUrl: payment.invoiceUrl ?? null,
      status: payment.status === "RECEIVED" || payment.status === "CONFIRMED" ? "paid" : "pending",
      pix,
    };
  } catch (error) {
    await prisma.storeOrder.update({
      where: { id: order.id },
      data: { status: "canceled" },
    });
    if (error instanceof AsaasApiError) {
      throw new PlayerPortalError(502, error.message);
    }
    throw error;
  }
}

export async function createPlayerInterest(
  playerId: string,
  input: {
    productId: string;
    size?: string | null;
    customName?: string | null;
    customNumber?: string | null;
  },
) {
  const player = await prisma.player.findUnique({ where: { id: playerId } });
  if (!player?.phone) {
    throw new PlayerPortalError(400, "Cadastre um celular antes de pedir.");
  }
  const product = await prisma.storeProduct.findUnique({ where: { id: input.productId } });
  if (!product?.active) throw new PlayerPortalError(404, "Produto não encontrado.");
  if (!product.externalUrl && product.priceFrom != null) {
    throw new PlayerPortalError(400, "Este produto já pode ser comprado no portal.");
  }
  const created = await prisma.storeInterest.create({
    data: {
      productId: product.id,
      teamId: product.teamId,
      playerId,
      buyerName: player.name,
      phone: player.phone,
      size: input.size?.trim() || null,
      customName: input.customName?.trim() || null,
      customNumber: input.customNumber?.trim() || null,
    },
    select: { id: true },
  });
  return created;
}

export async function getPlayerHomeSummary(playerId: string) {
  const player = await prisma.player.findUnique({
    where: { id: playerId },
    select: { id: true, feeType: true },
  });
  if (!player) throw new PlayerPortalError(404, "Jogador não encontrado.");

  const roster = await prisma.seasonRoster.findFirst({
    where: { playerId, season: { isCurrent: true } },
    select: {
      teamId: true,
      seasonId: true,
      season: { select: { competition: { select: { yellowCardLimit: true } } } },
    },
  });

  let nextMatch: {
    id: string;
    round: number;
    date: string;
    hasKickoffTime: boolean;
    venue: string;
    home: string;
    away: string;
  } | null = null;

  const limit = roster?.season.competition.yellowCardLimit ?? 3;
  let yellowCards = 0;
  let suspended = false;

  if (roster?.teamId) {
    const match = await prisma.match.findFirst({
      where: {
        seasonId: roster.seasonId,
        status: { in: ["scheduled", "lineups_set"] },
        OR: [{ homeTeamId: roster.teamId }, { awayTeamId: roster.teamId }],
      },
      orderBy: [{ round: "asc" }, { date: "asc" }],
      include: { homeTeam: true, awayTeam: true },
    });
    if (match) {
      nextMatch = {
        id: match.id,
        round: match.round,
        date: match.date.toISOString(),
        hasKickoffTime: match.hasKickoffTime,
        venue: match.venue,
        home: match.homeTeam.shortName,
        away: match.awayTeam.shortName,
      };
      const { getSuspensionsForMatch } = await import("../services/suspensions.js");
      const suspensions = await getSuspensionsForMatch(match.id);
      suspended = suspensions.some((row) => row.playerId === playerId);
    }
    const { getSeasonDiscipline } = await import("../services/discipline.js");
    const board = await getSeasonDiscipline(roster.seasonId);
    yellowCards = board?.rows.find((row) => row.playerId === playerId)?.yellowCards ?? 0;
    if ((board?.rows.find((row) => row.playerId === playerId)?.gamesRemaining ?? 0) > 0) {
      suspended = true;
    }
  }

  const metrics = await playerMetrics(playerId);
  let fee: { monthLabel: string; status: string } | null = null;
  if (player.feeType === "mensalista") {
    const charges = await listPlayerCharges(playerId);
    const current = charges.charges.find((charge) => charge.month === metrics.community.month) ?? null;
    fee = {
      monthLabel: metrics.community.monthLabel,
      status: current?.status ?? "none",
    };
  }

  return {
    nextMatch,
    discipline: {
      suspended,
      yellowCards,
      yellowLimit: limit,
      label: suspended ? "Suspenso no próximo jogo" : `${yellowCards} de ${limit} amarelos`,
    },
    fee,
    community: metrics.community,
  };
}
