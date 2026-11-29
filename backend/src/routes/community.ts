import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAdmin, requireUser, type AuthUser } from "../core/auth.js";
import { enforceAdminCapability } from "../services/admin-access.js";
import { writeAudit } from "../services/audit.js";
import { getCaptainInfo } from "../services/captain.js";
import { CommunityError } from "../community/ledger.js";
import {
  approveReferral,
  closeCommunityMonth,
  createReferral,
  getAdminOverview,
  getMatchMarks,
  getPublicBoard,
  getStatement,
  grantCouncilBonus,
  playerIdForUser,
  rejectReferral,
  reverseEntry,
  saveMatchMarks,
  saveScoreSettings,
} from "../community/service.js";

function adminOf(request: { adminUser?: AuthUser }): AuthUser {
  const user = request.adminUser;
  if (!user) throw new CommunityError(401, "Faça login para continuar.");
  return user;
}

function sendCommunityError(
  reply: { code: (status: number) => { send: (body: unknown) => unknown } },
  error: unknown,
) {
  if (error instanceof CommunityError) {
    return reply.code(error.statusCode).send({ error: error.message });
  }
  throw error;
}

const settingsSchema = z.object({
  onTimePoints: z.number().int(),
  latePoints: z.number().int(),
  paidOnTimePoints: z.number().int(),
  ratingVotePoints: z.number().int(),
  ratingVoteDeadlineHours: z.number().int(),
  referralPoints: z.number().int(),
  helpLowPoints: z.number().int(),
  helpHighPoints: z.number().int(),
  helpCapPerMatch: z.number().int(),
  presencePoints: z.number().int(),
  noShowPoints: z.number().int(),
  councilBonusPoints: z.number().int(),
});

const marksSchema = z.object({
  marks: z.array(
    z.object({
      playerId: z.string().uuid(),
      arrival: z.enum(["on_time", "late", "none"]),
      helpPoints: z.number().int().min(0).max(20),
      attendance: z.enum(["presence", "no_show", "none"]),
      referral: z.boolean().optional(),
      council: z.boolean().optional(),
    }),
  ),
});

export async function communityRoutes(app: FastifyInstance) {
  app.addHook("preHandler", async (request, reply) => {
    const path = request.url.split("?")[0] ?? request.url;
    if (!path.startsWith("/api/admin/community")) return;
    const user = await requireAdmin(request, reply);
    if (!user) return reply;
    if (!(await enforceAdminCapability(user, request, reply))) return reply;
    (request as { adminUser?: AuthUser }).adminUser = user;
  });

  app.get("/api/community/ranking", async (request, reply) => {
    try {
      const query = z.object({ month: z.string().optional() }).parse(request.query);
      return await getPublicBoard(query.month);
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.post("/api/community/referrals", async (request, reply) => {
    try {
      const user = await requireUser(request, reply);
      if (!user) return;
      const playerId = await playerIdForUser(user.id);
      if (!playerId) {
        return reply
          .code(400)
          .send({ error: "Sua conta não está ligada a um jogador." });
      }
      const body = z
        .object({
          referredName: z.string().min(2).max(120),
          referredPlayerId: z.string().uuid().nullable().optional(),
          note: z.string().max(280).nullable().optional(),
        })
        .parse(request.body);
      const created = await createReferral({
        referrerPlayerId: playerId,
        referredName: body.referredName,
        referredPlayerId: body.referredPlayerId,
        note: body.note,
        createdById: user.id,
      });
      return reply.code(201).send(created);
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.get("/api/admin/community", async (request, reply) => {
    try {
      const query = z.object({ month: z.string().optional() }).parse(request.query);
      return await getAdminOverview(query.month);
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.put("/api/admin/community/settings", async (request, reply) => {
    try {
      const admin = adminOf(request as { adminUser?: AuthUser });
      const body = settingsSchema.parse(request.body);
      const settings = await saveScoreSettings(body);
      await writeAudit({
        userId: admin.id,
        userEmail: admin.email,
        action: "update",
        entityType: "community_settings",
        entityId: "default",
        description: "Atualizou a tabela de pontos da Comunidade SFL",
        details: body,
      });
      return settings;
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.get("/api/admin/community/matches/:matchId", async (request, reply) => {
    try {
      const { matchId } = z.object({ matchId: z.string().uuid() }).parse(request.params);
      return await getMatchMarks(matchId);
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.post("/api/admin/community/matches/:matchId/marks", async (request, reply) => {
    try {
      const admin = adminOf(request as { adminUser?: AuthUser });
      const { matchId } = z.object({ matchId: z.string().uuid() }).parse(request.params);
      const body = marksSchema.parse(request.body);
      const saved = await saveMatchMarks({
        matchId,
        marks: body.marks,
        actorId: admin.id,
        allowBonus: true,
      });
      await writeAudit({
        userId: admin.id,
        userEmail: admin.email,
        action: "update",
        entityType: "community_score",
        entityId: matchId,
        description: "Lançou pontos da Comunidade SFL no jogo",
        details: { marks: body.marks.length },
      });
      return saved;
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.post("/api/admin/community/bonus", async (request, reply) => {
    try {
      const admin = adminOf(request as { adminUser?: AuthUser });
      const body = z
        .object({
          playerId: z.string().uuid(),
          note: z.string().max(280).nullable().optional(),
        })
        .parse(request.body);
      const created = await grantCouncilBonus({
        playerId: body.playerId,
        note: body.note,
        actorId: admin.id,
      });
      await writeAudit({
        userId: admin.id,
        userEmail: admin.email,
        action: "create",
        entityType: "community_score",
        entityId: created.id,
        description: "Lançou bônus do conselho na Comunidade SFL",
        details: body,
      });
      return created;
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.post("/api/admin/community/entries/:entryId/reverse", async (request, reply) => {
    try {
      const admin = adminOf(request as { adminUser?: AuthUser });
      const { entryId } = z.object({ entryId: z.string().uuid() }).parse(request.params);
      const reversed = await reverseEntry(entryId, admin.id);
      await writeAudit({
        userId: admin.id,
        userEmail: admin.email,
        action: "update",
        entityType: "community_score",
        entityId: entryId,
        description: "Estornou lançamento da Comunidade SFL",
      });
      return reversed;
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.get("/api/admin/community/players/:playerId/statement", async (request, reply) => {
    try {
      const { playerId } = z.object({ playerId: z.string().uuid() }).parse(request.params);
      const query = z.object({ month: z.string().optional() }).parse(request.query);
      return await getStatement(playerId, query.month);
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.post("/api/admin/community/referrals", async (request, reply) => {
    try {
      const admin = adminOf(request as { adminUser?: AuthUser });
      const body = z
        .object({
          referrerPlayerId: z.string().uuid(),
          referredName: z.string().min(2).max(120),
          referredPlayerId: z.string().uuid().nullable().optional(),
          note: z.string().max(280).nullable().optional(),
        })
        .parse(request.body);
      const created = await createReferral({ ...body, createdById: admin.id });
      await writeAudit({
        userId: admin.id,
        userEmail: admin.email,
        action: "create",
        entityType: "community_referral",
        entityId: created.id,
        description: "Registrou indicação na Comunidade SFL",
        details: body,
      });
      return reply.code(201).send(created);
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.post("/api/admin/community/referrals/:referralId/approve", async (request, reply) => {
    try {
      const admin = adminOf(request as { adminUser?: AuthUser });
      const { referralId } = z.object({ referralId: z.string().uuid() }).parse(request.params);
      const body = z
        .object({ referredPlayerId: z.string().uuid().optional() })
        .parse(request.body ?? {});
      const result = await approveReferral(admin, referralId, body.referredPlayerId);
      await writeAudit({
        userId: admin.id,
        userEmail: admin.email,
        action: "update",
        entityType: "community_referral",
        entityId: referralId,
        description: "Aprovou indicação da Comunidade SFL",
      });
      return result;
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.post("/api/admin/community/referrals/:referralId/reject", async (request, reply) => {
    try {
      const admin = adminOf(request as { adminUser?: AuthUser });
      const { referralId } = z.object({ referralId: z.string().uuid() }).parse(request.params);
      const result = await rejectReferral(admin, referralId);
      await writeAudit({
        userId: admin.id,
        userEmail: admin.email,
        action: "update",
        entityType: "community_referral",
        entityId: referralId,
        description: "Recusou indicação da Comunidade SFL",
      });
      return result;
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.post("/api/admin/community/months/:monthKey/close", async (request, reply) => {
    try {
      const admin = adminOf(request as { adminUser?: AuthUser });
      const { monthKey } = z.object({ monthKey: z.string() }).parse(request.params);
      const closed = await closeCommunityMonth(admin, monthKey);
      await writeAudit({
        userId: admin.id,
        userEmail: admin.email,
        action: "create",
        entityType: "community_month",
        entityId: closed.id,
        description: `Fechou a Comunidade SFL de ${monthKey}`,
        details: {
          champion: closed.championName,
          prizeMonth: closed.prizeMonth,
          waived: closed.waived,
        },
      });
      return closed;
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.get("/api/captain/community/matches/:matchId", async (request, reply) => {
    try {
      const user = await requireUser(request, reply);
      if (!user) return;
      const info = await getCaptainInfo(user.id);
      if (!info) return reply.code(403).send({ error: "Não é capitão" });
      const { matchId } = z.object({ matchId: z.string().uuid() }).parse(request.params);
      return await getMatchMarks(matchId, info.teamId);
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });

  app.post("/api/captain/community/matches/:matchId/marks", async (request, reply) => {
    try {
      const user = await requireUser(request, reply);
      if (!user) return;
      const info = await getCaptainInfo(user.id);
      if (!info) return reply.code(403).send({ error: "Não é capitão" });
      const { matchId } = z.object({ matchId: z.string().uuid() }).parse(request.params);
      const body = marksSchema.parse(request.body);
      return await saveMatchMarks({
        matchId,
        marks: body.marks,
        actorId: user.id,
        teamId: info.teamId,
      });
    } catch (error) {
      return sendCommunityError(reply, error);
    }
  });
}
