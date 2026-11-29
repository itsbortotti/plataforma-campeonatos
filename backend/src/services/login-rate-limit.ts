/** Chave do limite de login: IP e usuário juntos, para não travar o campo inteiro. */
export function loginRateLimitKey(ip: string, email: unknown): string {
  const login = typeof email === "string" ? email.trim().toLowerCase() : "";
  return `${ip}\n${login}`;
}

/** Limite do portal. O código e o link não entram na chave. */
export function playerLoginRateLimitKey(ip: string, phone: unknown): string {
  const digits = typeof phone === "string" ? phone.replace(/\D/g, "") : "";
  return `player\n${ip}\n${digits}`;
}