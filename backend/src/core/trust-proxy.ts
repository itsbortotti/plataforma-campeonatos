/**
 * Só confia em proxy de rede privada (loopback, link-local, unique-local).
 * O Render entra por aí. Um cliente que chega direto no processo não consegue
 * inventar o IP pelo X-Forwarded-For.
 * TRUSTED_PROXIES, se existir, substitui a lista (IPs ou CIDRs separados por vírgula).
 */
export function trustedProxySetting(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.TRUSTED_PROXIES?.trim();
  return raw || "loopback, linklocal, uniquelocal";
}
