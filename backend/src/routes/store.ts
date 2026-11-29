import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAdmin, type AuthUser } from "../core/auth.js";
import { enforceAdminCapability } from "../services/admin-access.js";
import {
  createStoreInterest,
  exportStoreInterestsCsv,
  getAdminStore,
  getPublicStore,
  updateStoreProduct,
} from "../services/store.js";
import {
  StoreError,
  createHitLimiter,
  interestRateLimitKey,
} from "../services/store-catalog.js";

const allowInterest = createHitLimiter(8, 15 * 60 * 1000);

function sendStoreError(
  reply: { code: (status: number) => { send: (body: unknown) => unknown } },
  error: unknown,
) {
  if (error instanceof StoreError) {
    return reply.code(error.statusCode).send({ error: error.message });
  }
  throw error;
}

export async function storeRoutes(app: FastifyInstance) {
  app.addHook("preHandler", async (request, reply) => {
    const path = request.url.split("?")[0] ?? request.url;
    if (!path.startsWith("/api/admin/store")) return;
    const user = await requireAdmin(request, reply);
    if (!user) return;
    if (!(await enforceAdminCapability(user, request, reply))) return;
    (request as { adminUser?: AuthUser }).adminUser = user;
  });

  app.get("/api/store", async (_request, reply) => {
    try {
      return await getPublicStore();
    } catch (error) {
      return sendStoreError(reply, error);
    }
  });

  app.post("/api/store/interests", async (request, reply) => {
    const body = (request.body ?? {}) as { phone?: unknown };
    const key = interestRateLimitKey(request.ip || "unknown", body.phone);
    if (!allowInterest(key)) {
      return reply.code(429).send({
        error: "Muitos pedidos seguidos. Espere um pouco e tente de novo.",
      });
    }
    try {
      const created = await createStoreInterest(request.body);
      return reply.code(201).send(created);
    } catch (error) {
      return sendStoreError(reply, error);
    }
  });

  app.get("/api/admin/store", async (_request, reply) => {
    try {
      return await getAdminStore();
    } catch (error) {
      return sendStoreError(reply, error);
    }
  });

  app.patch("/api/admin/store/products/:id", async (request, reply) => {
    try {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const admin = (request as { adminUser?: AuthUser }).adminUser;
      if (!admin) {
        return reply.code(401).send({ error: "Faça login para continuar." });
      }
      return await updateStoreProduct(id, request.body, admin);
    } catch (error) {
      return sendStoreError(reply, error);
    }
  });

  app.get("/api/admin/store/interests.csv", async (_request, reply) => {
    try {
      const csv = await exportStoreInterestsCsv();
      return reply
        .header("Content-Type", "text/csv; charset=utf-8")
        .header(
          "Content-Disposition",
          'attachment; filename="interesses-loja-sfl.csv"',
        )
        .send(csv);
    } catch (error) {
      return sendStoreError(reply, error);
    }
  });
}
