import { normalizeBrazilMobile } from "./phone.js";

export class PlayerContactError extends Error {
  readonly statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = "PlayerContactError";
  }
}

export function requirePlayerName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (name.length < 2 || name.length > 120) {
    throw new PlayerContactError("Informe o nome do jogador.");
  }
  return name;
}

export function requirePlayerPhone(value: unknown): string {
  const phone = normalizeBrazilMobile(typeof value === "string" ? value : "");
  if (!phone) {
    throw new PlayerContactError(
      "Informe um celular válido, com DDD. Ex.: (11) 98888-7777.",
    );
  }
  return phone;
}

/** No patch, ausência do campo mantém o valor. String vazia não apaga o celular. */
export function patchPlayerPhone(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  return requirePlayerPhone(value);
}

export function patchPlayerName(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  return requirePlayerName(value);
}
