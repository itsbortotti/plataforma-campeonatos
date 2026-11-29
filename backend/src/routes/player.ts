import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { isZodError } from "../core/zod-errors.js";
import { AsaasApiError } from "../billing/asaas-client.js";
import { BillingError } from "../billing/service.js";
import { requireAdmin } from "../core/auth.js";
import { writeAudit } from "../services/audit.js";
import { playerLoginRateLimitKey } from "../services/login-rate-limit.js";
import { PlayerContactError } from "../services/player-contact.js";
import {
  choosePix,
  consumeAccessLink,
  createPlayerAccessLink,
  createPlayerInterest,
  createPlayerStoreOrder,
  getPlayerProfile,
  listPlayerCharges,
  listPlayerStore,
  payPlayerCharge,
  playerMetrics,
  PlayerPortalError,
  savePlayerCard,
  setAutoCharge,
  startPhoneLogin,
  updatePlayerProfile,
  verifyPhoneLogin,
} from "../player/portal.js";
import { clearPlayerCookie, requirePlayer, setPlayerCookie } from "../player/session.js";

function sendError(reply: FastifyReply, error: unknown) {
  if (
    error instanceof PlayerPortalError ||
    error instanceof PlayerContactError ||
    error instanceof BillingError
  ) {
    return reply.code(error.statusCode).send({ error: error.message });
  }
  if (error instanceof AsaasApiError) {
    return reply.code(502).send({ error: error.message });
  }
  throw error;
}

const loginLimit = {
  config: {
    rateLimit: {
      max: 5,
      timeWindow: 15 * 60 * 1000,
      keyGenerator: (request: { ip: string; body?: unknown }) => {
        const body = (request.body ?? {}) as { phone?: unknown };
        return playerLoginRateLimitKey(request.ip, body.phone);
      },
      errorResponseBuilder: () => ({
        statusCode: 429,
        error: "Muitas tentativas. Espere alguns minutos e tente de novo.",
      }),
    },
  },
};

export async function playerRoutes(app: FastifyInstance) {
  app.post("/api/player/login/start", loginLimit, async (request, reply) => {
    try {
      const body = z.object({ phone: z.string().min(8).max(20) }).parse(request.body);
      return await startPhoneLogin(body.phone);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/player/login/verify", loginLimit, async (request, reply) => {
    try {
      const body = z
        .object({ phone: z.string().min(8).max(20), code: z.string().min(4).max(8) })
        .parse(request.body);
      const playerId = await verifyPhoneLogin(body.phone, body.code);
      const token = await reply.jwtSign(
        { sub: playerId, typ: "player" },
        { expiresIn: "30d" },
      );
      setPlayerCookie(reply, token);
      return { ok: true };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/player/login/magic", {
    config: {
      rateLimit: {
        max: 5,
        timeWindow: 15 * 60 * 1000,
        keyGenerator: (request: { ip: string }) => playerLoginRateLimitKey(request.ip, "magic"),
        errorResponseBuilder: () => ({
          statusCode: 429,
          error: "Muitas tentativas. Espere alguns minutos e tente de novo.",
        }),
      },
    },
  }, async (request, reply) => {
    try {
      const body = z.object({ token: z.string().min(20).max(200) }).parse(request.body);
      const playerId = await consumeAccessLink(body.token);
      const token = await reply.jwtSign(
        { sub: playerId, typ: "player" },
        { expiresIn: "30d" },
      );
      setPlayerCookie(reply, token);
      return { ok: true };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/player/logout", async (_request, reply) => {
    clearPlayerCookie(reply);
    return { ok: true };
  });

  app.get("/api/player/me", async (request, reply) => {
    const player = await requirePlayer(request, reply);
    if (!player) return;
    try {
      return await getPlayerProfile(player.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.patch("/api/player/me", async (request, reply) => {
    const player = await requirePlayer(request, reply);
    if (!player) return;
    try {
      const body = z
        .object({
          name: z.string().max(120).optional(),
          phone: z.string().max(20).optional(),
          email: z.string().max(160).nullable().optional(),
          cpf: z.string().max(18).nullable().optional(),
        })
        .parse(request.body);
      return await updatePlayerProfile(player.id, body);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/player/payment/card", async (request, reply) => {
    const player = await requirePlayer(request, reply);
    if (!player) return;
    try {
      const body = z
        .object({
          holderName: z.string().min(3).max(80),
          number: z.string().min(12).max(24),
          expiryMonth: z.string().min(1).max(2),
          expiryYear: z.string().min(4).max(4),
          ccv: z.string().min(3).max(4),
          cpf: z.string().min(11).max(18),
          email: z.string().email().optional().nullable(),
          postalCode: z.string().min(8).max(12),
          addressNumber: z.string().min(1).max(20),
        })
        .parse(request.body);
      return await savePlayerCard(player.id, body, request.ip);
    } catch (error) {
      if (isZodError(error)) {
        return reply.code(400).send({ error: "Confira os dados do cartão." });
      }
      return sendError(reply, error);
    }
  });

  app.post("/api/player/payment/pix", async (request, reply) => {
    const player = await requirePlayer(request, reply);
    if (!player) return;
    try {
      return await choosePix(player.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/player/payment/auto", async (request, reply) => {
    const player = await requirePlayer(request, reply);
    if (!player) return;
    try {
      const body = z.object({ enabled: z.boolean() }).parse(request.body);
      return await setAutoCharge(player.id, body.enabled);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/api/player/charges", async (request, reply) => {
    const player = await requirePlayer(request, reply);
    if (!player) return;
    try {
      return await listPlayerCharges(player.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/player/charges/:id/pay", async (request, reply) => {
    const player = await requirePlayer(request, reply);
    if (!player) return;
    try {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const body = z.object({ method: z.enum(["PIX", "CREDIT_CARD"]) }).parse(request.body);
      return await payPlayerCharge(player.id, id, body.method, request.ip);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/api/player/store", async (request, reply) => {
    const player = await requirePlayer(request, reply);
    if (!player) return;
    try {
      return await listPlayerStore(player.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/player/store/orders", async (request, reply) => {
    const player = await requirePlayer(request, reply);
    if (!player) return;
    try {
      const body = z
        .object({
          productId: z.string().uuid(),
          method: z.enum(["PIX", "CREDIT_CARD"]),
          size: z.string().max(20).nullable().optional(),
          customName: z.string().max(40).nullable().optional(),
          customNumber: z.string().max(4).nullable().optional(),
        })
        .parse(request.body);
      return await createPlayerStoreOrder(player.id, body, request.ip);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/player/store/interests", async (request, reply) => {
    const player = await requirePlayer(request, reply);
    if (!player) return;
    try {
      const body = z
        .object({
          productId: z.string().uuid(),
          size: z.string().max(20).nullable().optional(),
          customName: z.string().max(40).nullable().optional(),
          customNumber: z.string().max(4).nullable().optional(),
        })
        .parse(request.body);
      return await createPlayerInterest(player.id, body);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/api/player/metrics", async (request, reply) => {
    const player = await requirePlayer(request, reply);
    if (!player) return;
    try {
      return await playerMetrics(player.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/api/admin/players/:id/access-link", async (request, reply) => {
    const admin = await requireAdmin(request, reply);
    if (!admin) return;
    try {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const created = await createPlayerAccessLink(id, admin.id);
      await writeAudit({
        userId: admin.id,
        userEmail: admin.email,
        action: "create",
        entityType: "player_access_link",
        entityId: id,
        description: "Gerou link de acesso do portal do jogador",
      });
      return created;
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
