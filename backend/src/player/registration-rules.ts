import { timingSafeEqual } from "node:crypto";
import { isValidCpf, maskCpf, onlyDigits } from "../billing/domain.js";
import { nationalMobileDigits, normalizeBrazilMobile } from "../services/phone.js";

export const LOGIN_INVALID = "E-mail ou senha incorretos.";
export const LOGIN_PENDING = "Seu cadastro está aguardando aprovação do admin.";
export const LOGIN_LOCKED = "Muitas tentativas. Espere alguns minutos e tente de novo.";

export const LOGIN_FAILURE_LIMIT = 5;
export const LOGIN_LOCK_MS = 15 * 60 * 1000;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_WINDOW_MAX = 8;

export type RegistrationStatus = "pending" | "approved" | "rejected";
export type FeeType = "mensalista" | "avulso";

export type RegistrationDraft = {
  name: string;
  nickname: string;
  phone: string;
  nationalPhone: string;
  cpf: string;
  email: string;
};

export function normalizeLoginEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isLoginEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 160;
}

/** Senha do portal: DDD + número, sem o 55. */
export function passwordDigitsFromInput(raw: string): string | null {
  return nationalMobileDigits(raw);
}

export function digitsMatch(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

export function validateRegistration(input: {
  name: string;
  phone: string;
  cpf: string;
  email: string;
}): { ok: true; draft: RegistrationDraft } | { ok: false; error: string } {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 120) {
    return { ok: false, error: "Informe o nome do jogador." };
  }
  const phone = normalizeBrazilMobile(input.phone);
  const nationalPhone = phone ? phone.slice(3) : null;
  if (!phone || !nationalPhone) {
    return { ok: false, error: "Informe um celular válido, com DDD." };
  }
  const cpf = onlyDigits(input.cpf);
  if (!isValidCpf(cpf)) {
    return { ok: false, error: "CPF inválido." };
  }
  const email = normalizeLoginEmail(input.email);
  if (!isLoginEmail(email)) {
    return { ok: false, error: "E-mail inválido." };
  }
  const nickname = name.split(" ")[0]?.slice(0, 40) || name.slice(0, 40);
  return { ok: true, draft: { name, nickname, phone, nationalPhone, cpf, email } };
}

/** Resposta única do autocadastro. Não diz qual dado já existe. */
export const REGISTRATION_TAKEN =
  "Não foi possível concluir o cadastro. Se você já joga, entre ou fale com o admin.";

export function duplicateFieldMessage(target: string): string {
  const key = target.toLowerCase();
  if (key.includes("email")) return "Este e-mail já está cadastrado.";
  if (key.includes("phone")) return "Este celular já está cadastrado.";
  if (key.includes("cpf")) return "Este CPF já está cadastrado.";
  return "Estes dados já estão cadastrados.";
}

export type LoginFacts = {
  exists: boolean;
  active: boolean;
  status: RegistrationStatus;
  passwordMatches: boolean;
  locked: boolean;
};

export type LoginDecision = "ok" | "pending" | "invalid" | "locked";

export function decideLogin(facts: LoginFacts): LoginDecision {
  if (!facts.exists) return "invalid";
  if (facts.locked) return "locked";
  if (!facts.passwordMatches || !facts.active) return "invalid";
  if (facts.status === "pending" || facts.status === "rejected") return "pending";
  if (facts.status !== "approved") return "invalid";
  return "ok";
}

export function loginMessage(decision: Exclude<LoginDecision, "ok">): string {
  if (decision === "pending") return LOGIN_PENDING;
  if (decision === "locked") return LOGIN_LOCKED;
  return LOGIN_INVALID;
}

export function nextLock(attempts: number, now: Date): { attempts: number; lockedUntil: Date | null } {
  const total = attempts + 1;
  if (total >= LOGIN_FAILURE_LIMIT) {
    return { attempts: total, lockedUntil: new Date(now.getTime() + LOGIN_LOCK_MS) };
  }
  return { attempts: total, lockedUntil: null };
}

export function windowIsFull(
  timestamps: number[],
  now: number,
  max = LOGIN_WINDOW_MAX,
  windowMs = LOGIN_WINDOW_MS,
): boolean {
  return timestamps.filter((stamp) => now - stamp < windowMs).length >= max;
}

export function hitWindow(
  timestamps: number[],
  now: number,
  max = LOGIN_WINDOW_MAX,
  windowMs = LOGIN_WINDOW_MS,
): { limited: boolean; next: number[] } {
  const fresh = timestamps.filter((stamp) => now - stamp < windowMs);
  if (fresh.length >= max) return { limited: true, next: fresh };
  return { limited: false, next: [...fresh, now] };
}

export function monthlyChargeEligible(player: {
  isActive: boolean;
  registrationStatus: RegistrationStatus;
  feeType: FeeType;
}): boolean {
  return player.isActive && player.registrationStatus === "approved" && player.feeType === "mensalista";
}

export { maskCpf };

const PUBLIC_KEYS = new Set(["id", "name", "nickname", "position", "photoUrl", "isActive"]);

/** Garante que a resposta pública não carregue CPF, e-mail, telefone nem senha. */
export function toPublicPlayer(row: {
  id: string;
  name: string;
  nickname: string;
  position: string;
  photoUrl: string | null;
  isActive: boolean;
  email?: string | null;
  cpf?: string | null;
  phone?: string | null;
  passwordHash?: string | null;
}) {
  const pub = {
    id: row.id,
    name: row.name,
    nickname: row.nickname,
    position: row.position,
    photoUrl: row.photoUrl,
    isActive: row.isActive,
  };
  for (const key of Object.keys(pub)) {
    if (!PUBLIC_KEYS.has(key)) {
      throw new Error(`Campo público inesperado: ${key}`);
    }
  }
  return pub;
}
