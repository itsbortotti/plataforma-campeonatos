import bcrypt from "bcryptjs";
import type { PlayerFeeType } from "@prisma/client";
import { prisma } from "../core/prisma.js";
import { nationalMobileDigits } from "../services/phone.js";
import { writeAudit } from "../services/audit.js";
import {
  decideLogin,
  digitsMatch,
  duplicateFieldMessage,
  REGISTRATION_TAKEN,
  hitWindow,
  loginMessage,
  windowIsFull,
  nextLock,
  passwordDigitsFromInput,
  validateRegistration,
  type FeeType,
  type RegistrationStatus,
} from "./registration-rules.js";
import { PlayerPortalError } from "./portal.js";

const buckets = new Map<string, number[]>();

export function resetLoginWindows() {
  buckets.clear();
}

function assertWindow(ip: string, email: string, now: number) {
  for (const key of [`ip:${ip}`, `email:${email}`]) {
    if (windowIsFull(buckets.get(key) ?? [], now)) {
      throw new PlayerPortalError(429, loginMessage("locked"));
    }
  }
}

function recordWindow(ip: string, email: string, now: number) {
  for (const key of [`ip:${ip}`, `email:${email}`]) {
    const hit = hitWindow(buckets.get(key) ?? [], now);
    buckets.set(key, hit.next);
  }
}

function uniqueError(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  if (error.code !== "P2002") return null;
  const target = String((error as { meta?: { target?: unknown } }).meta?.target ?? "");
  return duplicateFieldMessage(target);
}

export async function hashPortalPassword(phoneE164: string): Promise<string> {
  const digits = nationalMobileDigits(phoneE164);
  if (!digits) throw new PlayerPortalError(400, "Informe um celular válido, com DDD.");
  return bcrypt.hash(digits, 10);
}

async function passwordMatches(player: {
  phone: string | null;
  passwordHash: string | null;
}, rawPassword: string): Promise<boolean> {
  const digits = passwordDigitsFromInput(rawPassword);
  if (!digits) return false;
  if (player.passwordHash) return bcrypt.compare(digits, player.passwordHash);
  const stored = nationalMobileDigits(player.phone);
  if (!stored) return false;
  return digitsMatch(stored, digits);
}

export async function registerPlayer(input: {
  name: string;
  phone: string;
  cpf: string;
  email: string;
}) {
  const parsed = validateRegistration(input);
  if (!parsed.ok) throw new PlayerPortalError(400, parsed.error);
  const { draft } = parsed;

  const [byPhone, byEmail, byCpf, billingCpf] = await Promise.all([
    prisma.player.findUnique({ where: { phone: draft.phone }, select: { id: true } }),
    prisma.player.findUnique({ where: { email: draft.email }, select: { id: true } }),
    prisma.player.findUnique({ where: { cpf: draft.cpf }, select: { id: true } }),
    prisma.playerBilling.findFirst({ where: { cpf: draft.cpf }, select: { id: true } }),
  ]);
  if (byPhone || byEmail || byCpf || billingCpf) {
    throw new PlayerPortalError(409, REGISTRATION_TAKEN);
  }

  try {
    const player = await prisma.player.create({
      data: {
        name: draft.name,
        nickname: draft.nickname,
        position: "MEI",
        phone: draft.phone,
        email: draft.email,
        cpf: draft.cpf,
        passwordHash: await hashPortalPassword(draft.phone),
        registrationStatus: "pending",
        feeType: "mensalista",
        isActive: true,
      },
      select: { id: true, name: true, registrationStatus: true },
    });
    return {
      id: player.id,
      name: player.name,
      status: player.registrationStatus,
      message: "Cadastro enviado. Você entra depois que o admin aprovar.",
    };
  } catch (error) {
    if (uniqueError(error)) throw new PlayerPortalError(409, REGISTRATION_TAKEN);
    throw error;
  }
}

export async function loginWithPassword(emailRaw: string, passwordRaw: string, ip: string) {
  const email = emailRaw.trim().toLowerCase();
  assertWindow(ip || "unknown", email, Date.now());
  const player = email
    ? await prisma.player.findUnique({
        where: { email },
        select: {
          id: true,
          phone: true,
          passwordHash: true,
          isActive: true,
          registrationStatus: true,
          failedLoginAttempts: true,
          lockedUntil: true,
        },
      })
    : null;

  const now = new Date();
  const locked = Boolean(player?.lockedUntil && player.lockedUntil > now);
  const passwordOk = player ? await passwordMatches(player, passwordRaw) : false;
  const decision = decideLogin({
    exists: Boolean(player),
    active: Boolean(player?.isActive),
    status: (player?.registrationStatus ?? "approved") as RegistrationStatus,
    passwordMatches: passwordOk,
    locked,
  });

  if (!player || decision === "invalid") {
    recordWindow(ip || "unknown", email, Date.now());
    if (player && !passwordOk && !locked) {
      const lock = nextLock(player.failedLoginAttempts, now);
      await prisma.player.update({
        where: { id: player.id },
        data: { failedLoginAttempts: lock.attempts, lockedUntil: lock.lockedUntil },
      });
    }
    throw new PlayerPortalError(401, loginMessage("invalid"));
  }
  if (decision === "locked") {
    throw new PlayerPortalError(429, loginMessage("locked"));
  }
  if (decision === "pending") {
    throw new PlayerPortalError(403, loginMessage("pending"));
  }

  const data: { failedLoginAttempts: number; lockedUntil: null; passwordHash?: string } = {
    failedLoginAttempts: 0,
    lockedUntil: null,
  };
  if (!player.passwordHash && player.phone) {
    data.passwordHash = await hashPortalPassword(player.phone);
  }
  await prisma.player.update({ where: { id: player.id }, data });
  return player.id;
}

export async function listPendingRegistrations() {
  const rows = await prisma.player.findMany({
    where: { registrationStatus: "pending" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      nickname: true,
      phone: true,
      email: true,
      cpf: true,
      createdAt: true,
    },
  });
  const { maskCpf } = await import("../billing/domain.js");
  return {
    count: rows.length,
    items: rows.map((row) => ({
      id: row.id,
      name: row.name,
      nickname: row.nickname,
      phone: row.phone,
      email: row.email,
      cpfMasked: maskCpf(row.cpf),
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export async function approveRegistration(
  actor: { id: string; email: string },
  playerId: string,
  input: { teamId: string; feeType: FeeType },
) {
  const player = await prisma.player.findUnique({ where: { id: playerId } });
  if (!player || player.registrationStatus !== "pending") {
    throw new PlayerPortalError(404, "Cadastro pendente não encontrado.");
  }
  const team = await prisma.team.findUnique({ where: { id: input.teamId }, select: { id: true, name: true } });
  if (!team) throw new PlayerPortalError(400, "Escolha o time do jogador.");
  const season = await prisma.season.findFirst({ where: { isCurrent: true }, select: { id: true } });
  if (!season) throw new PlayerPortalError(400, "Defina a temporada atual antes de aprovar.");

  const feeType = input.feeType as PlayerFeeType;
  await prisma.$transaction(async (tx) => {
    await tx.player.update({
      where: { id: player.id },
      data: { registrationStatus: "approved", feeType, isActive: true },
    });
    await tx.seasonRoster.upsert({
      where: { seasonId_playerId: { seasonId: season.id, playerId: player.id } },
      create: { seasonId: season.id, playerId: player.id, teamId: team.id },
      update: { teamId: team.id },
    });
    if (player.cpf) {
      await tx.playerBilling.upsert({
        where: { playerId: player.id },
        create: { playerId: player.id, cpf: player.cpf },
        update: { cpf: player.cpf },
      });
    }
  });

  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "approve",
    entityType: "player_registration",
    entityId: player.id,
    description: `Aprovou ${player.name} no ${team.name} como ${feeType === "avulso" ? "avulso" : "mensalista"}`,
    details: { teamId: team.id, feeType, name: player.name },
  });
  return { id: player.id, feeType, teamId: team.id };
}

export async function rejectRegistration(actor: { id: string; email: string }, playerId: string) {
  const player = await prisma.player.findUnique({
    where: { id: playerId },
    select: { id: true, name: true, registrationStatus: true },
  });
  if (!player || player.registrationStatus !== "pending") {
    throw new PlayerPortalError(404, "Cadastro pendente não encontrado.");
  }
  await prisma.$transaction([
    prisma.player.update({
      where: { id: player.id },
      data: {
        registrationStatus: "rejected",
        isActive: false,
        email: null,
        phone: null,
        cpf: null,
        passwordHash: null,
      },
    }),
    prisma.playerBilling.updateMany({
      where: { playerId: player.id },
      data: { cpf: null },
    }),
  ]);
  await writeAudit({
    userId: actor.id,
    userEmail: actor.email,
    action: "reject",
    entityType: "player_registration",
    entityId: player.id,
    description: `Recusou o cadastro de ${player.name}`,
    details: { name: player.name },
  });
  return { id: player.id };
}
