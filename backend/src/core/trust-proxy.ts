/**
 * Proxies que podem informar o IP do jogador.
 * Rede privada cobre o Render e o localhost. A borda pública do Render é a
 * Cloudflare: sem esses intervalos o Fastify para nesse salto e o limite de
 * login vê um IP compartilhado.
 * Um cliente que chega direto, fora dessas redes, não consegue inventar o IP
 * pelo X-Forwarded-For. TRUSTED_PROXIES, se existir, substitui a lista.
 *
 * Intervalos da Cloudflare em 29/11/2026: https://www.cloudflare.com/ips/
 */
const CLOUDFLARE_PROXY_CIDRS = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
  "2400:cb00::/32",
  "2606:4700::/32",
  "2803:f800::/32",
  "2405:b500::/32",
  "2405:8100::/32",
  "2a06:98c0::/29",
  "2c0f:f248::/32",
];

export function trustedProxySetting(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.TRUSTED_PROXIES?.trim();
  if (raw) return raw;
  return ["loopback", "linklocal", "uniquelocal", ...CLOUDFLARE_PROXY_CIDRS].join(", ");
}
