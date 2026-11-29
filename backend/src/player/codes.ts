import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export function randomLoginCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashLoginCode(secret: string, phone: string, code: string): string {
  return createHash("sha256").update(`${secret}\n${phone}\n${code}`).digest("hex");
}

export function loginCodeMatches(
  secret: string,
  phone: string,
  code: string,
  hash: string,
): boolean {
  const next = hashLoginCode(secret, phone, code);
  const left = Buffer.from(next);
  const right = Buffer.from(hash);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function newAccessToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(raw).digest("hex");
  return { raw, hash };
}

export function hashAccessToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function playerAccessUrl(origin: string, rawToken: string): string {
  const url = new URL("/jogador", origin.replace(/\/$/, ""));
  url.searchParams.set("token", rawToken);
  return url.toString();
}

export function publicSiteOrigin(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const cors = (env.CORS_ORIGINS || "http://127.0.0.1:3000")
    .split(",")
    .map((item) => item.trim())
    .find(Boolean);
  return (cors || "http://127.0.0.1:3000").replace(/\/$/, "");
}

export function readOtpWebhookUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.PLAYER_OTP_WEBHOOK_URL?.trim() ?? "";
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol === "https:" || (url.protocol === "http:" && local)) return url.toString();
    return null;
  } catch {
    return null;
  }
}
