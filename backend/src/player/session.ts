import type { FastifyReply, FastifyRequest } from "fastify";
import { config } from "../core/config.js";
import { prisma } from "../core/prisma.js";

const cookieSecure =
  process.env.COOKIE_SECURE === "true" || process.env.NODE_ENV === "production";

export type PlayerSession = { id: string };

export function setPlayerCookie(reply: FastifyReply, token: string) {
  reply.setCookie(config.playerCookieName, token, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure,
    maxAge: 60 * 60 * 24 * 30,
  });
}

export function clearPlayerCookie(reply: FastifyReply) {
  reply.clearCookie(config.playerCookieName, {
    path: "/",
    secure: cookieSecure,
    sameSite: "lax",
  });
}

export async function resolvePlayer(
  request: FastifyRequest,
): Promise<PlayerSession | null> {
  const token = request.cookies[config.playerCookieName];
  if (!token) return null;
  try {
    const payload = await request.server.jwt.verify<{ sub?: string; typ?: string }>(token);
    if (payload.typ !== "player" || !payload.sub) return null;
    const player = await prisma.player.findUnique({
      where: { id: payload.sub },
      select: { id: true, isActive: true, registrationStatus: true },
    });
    if (!player?.isActive || player.registrationStatus !== "approved") return null;
    return { id: player.id };
  } catch {
    return null;
  }
}

export async function requirePlayer(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<PlayerSession | null> {
  const player = await resolvePlayer(request);
  if (!player) {
    reply.code(401).send({ error: "Entre com seu celular para continuar." });
    return null;
  }
  return player;
}
