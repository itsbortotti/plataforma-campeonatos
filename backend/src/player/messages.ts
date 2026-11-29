import { readOtpWebhookUrl } from "./codes.js";

type FetchLike = typeof fetch;

/**
 * Provedor plugável. Sem PLAYER_OTP_WEBHOOK_URL o envio fica desligado
 * e o admin usa o link de acesso.
 */
export async function sendLoginCode(
  input: { phone: string; code: string; name: string },
  fetchImpl: FetchLike = fetch,
  env: NodeJS.ProcessEnv = process.env,
): Promise<"sent" | "disabled"> {
  const url = readOtpWebhookUrl(env);
  if (!url) return "disabled";
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      phone: input.phone,
      code: input.code,
      name: input.name,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error("Não foi possível enviar o código.");
  }
  return "sent";
}
