import { onlyDigits } from "../billing/domain.js";

const DDD_MIN = 11;
const DDD_MAX = 99;

/**
 * Celular brasileiro para E.164.
 * Aceita (11) 98888-7777, 11988887777, 5511988887777 e +55 11 98888-7777.
 * O nono dígito é obrigatório: DDD + 9 + oito dígitos.
 */
export function normalizeBrazilMobile(value: string | null | undefined): string | null {
  if (!value) return null;
  let digits = onlyDigits(value);
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    digits = digits.slice(2);
  }
  if (digits.length !== 11) return null;
  const ddd = Number(digits.slice(0, 2));
  if (!Number.isInteger(ddd) || ddd < DDD_MIN || ddd > DDD_MAX) return null;
  if (digits[2] !== "9") return null;
  return `+55${digits}`;
}

/** DDD + número, sem o 55. É o formato que o Asaas espera em mobilePhone. */
export function nationalMobileDigits(value: string | null | undefined): string | null {
  const e164 = normalizeBrazilMobile(value);
  if (!e164) return null;
  return e164.slice(3);
}

export function formatBrazilMobile(value: string | null | undefined): string {
  const national = nationalMobileDigits(value);
  if (!national) return "";
  return `(${national.slice(0, 2)}) ${national.slice(2, 7)}-${national.slice(7)}`;
}
