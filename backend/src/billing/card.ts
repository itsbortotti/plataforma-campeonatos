/**
 * Resposta do POST /v3/creditCard/tokenize.
 * Guarda só token, bandeira e os 4 últimos. O número completo, se vier, não sai daqui.
 */
export function savedCardFromTokenizeResponse(body: unknown): {
  token: string;
  last4: string;
  brand: string;
} | null {
  if (!body || typeof body !== "object") return null;
  const row = body as {
    creditCardToken?: unknown;
    creditCardBrand?: unknown;
    creditCardNumber?: unknown;
  };
  const token = typeof row.creditCardToken === "string" ? row.creditCardToken.trim() : "";
  if (token.length < 8 || token.length > 200) return null;
  const last4 = last4Only(row.creditCardNumber);
  if (!last4) return null;
  const brandRaw = typeof row.creditCardBrand === "string" ? row.creditCardBrand.trim() : "";
  const brand = brandRaw.slice(0, 40);
  return { token, last4, brand };
}

function last4Only(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length === 4) return digits;
  if (digits.length >= 13 && digits.length <= 19) return digits.slice(-4);
  return null;
}
