import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AuthUser } from "../core/auth.js";
import { VotingError } from "../services/voting.js";
import {
  addSeasonVoter,
  applyVoteBlend,
  closeVoting,
  getVotingSummary,
  publishAwards,
  removeSeasonVoter,
  reopenVoting,
  saveRatingSettings,
  setWindowWeight,
} from "../services/voting.js";

function actor(request: { adminUser?: AuthUser }): AuthUser {
  const user = request.adminUser;
  if (!user) throw new VotingError(401, "Faça login para continuar.");
  return user;
}

function sendVotingError(
  reply: { code: (status: number) => { send: (body: unknown) => unknown } },
  error: unknown,
) {
  if (error instanceof VotingError) {
    return reply.code(error.statusCode).send({ error: error.message });
  }
  throw error;
}

/** Rotas autenticadas: o preHandler de /api/admin já rodou no app. */
export function registerVotingAdminRoutes(app: FastifyInstance) {
  app.get("/api/admin/matches/:id/voting", async (request, reply) => {
    try {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      return await getVotingSummary(id);
    } catch (error) {
      return sendVotingError(reply, error);
    }
  });

  app.put("/api/admin/matches/:id/voting/weight", async (request, reply) => {
    try {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const body = z
        .object({ formulaWeightPercent: z.number().int().min(0).max(100) })
        .parse(request.body);
      await setWindowWeight(
        actor(request as { adminUser?: AuthUser }),
        id,
        body.formulaWeightPercent,
      );
      return await getVotingSummary(id);
    } catch (error) {
      return sendVotingError(reply, error);
    }
  });

  app.post("/api/admin/matches/:id/voting/blend", async (request, reply) => {
    try {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      await applyVoteBlend(actor(request as { adminUser?: AuthUser }), id);
      return await getVotingSummary(id);
    } catch (error) {
      return sendVotingError(reply, error);
    }
  });

  app.post("/api/admin/matches/:id/voting/publish", async (request, reply) => {
    try {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const result = await publishAwards(actor(request as { adminUser?: AuthUser }), id);
      const summary = await getVotingSummary(id);
      return { ...summary, publish: result };
    } catch (error) {
      return sendVotingError(reply, error);
    }
  });

  app.post("/api/admin/matches/:id/voting/close", async (request, reply) => {
    try {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      await closeVoting(actor(request as { adminUser?: AuthUser }), id);
      return await getVotingSummary(id);
    } catch (error) {
      return sendVotingError(reply, error);
    }
  });

  app.post("/api/admin/matches/:id/voting/reopen", async (request, reply) => {
    try {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const body = z
        .object({ hours: z.number().int().min(1).max(336).optional() })
        .parse(request.body ?? {});
      await reopenVoting(actor(request as { adminUser?: AuthUser }), id, body.hours);
      return await getVotingSummary(id);
    } catch (error) {
      return sendVotingError(reply, error);
    }
  });

  app.put("/api/admin/rating-settings", async (request, reply) => {
    try {
      const body = z
        .object({
          votingWindowHours: z.number().int().min(1).max(336),
          formulaWeightPercent: z.number().int().min(0).max(100),
          bolaMurchaMinMinutes: z.number().int().min(0).max(120),
        })
        .parse(request.body);
      return await saveRatingSettings(actor(request as { adminUser?: AuthUser }), body);
    } catch (error) {
      return sendVotingError(reply, error);
    }
  });

  app.post("/api/admin/seasons/:seasonId/voters", async (request, reply) => {
    try {
      const { seasonId } = z.object({ seasonId: z.string().uuid() }).parse(request.params);
      const body = z.object({ userId: z.string().uuid() }).parse(request.body);
      return await addSeasonVoter(
        actor(request as { adminUser?: AuthUser }),
        seasonId,
        body.userId,
      );
    } catch (error) {
      return sendVotingError(reply, error);
    }
  });

  app.delete("/api/admin/voters/:id", async (request, reply) => {
    try {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      return await removeSeasonVoter(actor(request as { adminUser?: AuthUser }), id);
    } catch (error) {
      return sendVotingError(reply, error);
    }
  });
}
