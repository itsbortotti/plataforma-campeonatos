import type { MembershipRole } from "@prisma/client";
import type { FastifyReply } from "fastify";
import type { AuthUser } from "../core/auth.js";
import { isGlobalOwnerOrBootstrapAdmin, listMembershipsForUser } from "./memberships.js";
import { CAPABILITY_CATALOG, roleHasCapability } from "./role-permissions.js";

/**
 * Capacidades exigidas pela rota. Null = qualquer admin (sem toggle no perfil).
 * Lista = basta uma delas. O dono nunca é barrado, mesmo com o toggle desligado.
 */
export function capabilitiesForAdminRequest(method: string, url: string): string[] | null {
  const path = url.split("?")[0] ?? url;
  const verb = method.toUpperCase();

  if (path.startsWith("/api/storage/match-thumbnail")) return ["manage_fixtures"];
  if (path.startsWith("/api/storage/sponsor-logo")) return null;
  if (path.startsWith("/api/storage/system-logo")) return ["manage_league"];
  if (path.startsWith("/api/storage/player-photos")) return ["manage_players"];

  if (path.startsWith("/api/admin/billing")) return null;
  if (path.startsWith("/api/admin/community")) return null;
  if (path.startsWith("/api/admin/store")) return null;

  if (path.startsWith("/api/admin/notices") || path === "/api/admin/settings" || path.startsWith("/api/admin/settings")) {
    return ["manage_league"];
  }
  if (path.startsWith("/api/admin/audit")) return ["view_audit"];
  if (path.startsWith("/api/admin/role-permissions") || path.startsWith("/api/admin/memberships")) {
    return ["assign_roles"];
  }
  if (path.startsWith("/api/admin/users")) return ["manage_users"];
  if (path.startsWith("/api/admin/teams")) return ["manage_teams"];
  if (
    path.startsWith("/api/admin/players") ||
    path.startsWith("/api/admin/rosters") ||
    path.startsWith("/api/admin/registrations")
  ) {
    return ["manage_players"];
  }

  if (
    path.includes("/card-resets") ||
    path.includes("/manual-suspensions") ||
    path.includes("/discipline") ||
    /\/cards$/.test(path)
  ) {
    return ["manage_cards"];
  }
  if (path.includes("/generate-fixtures")) return ["manage_fixtures"];
  if (/^\/api\/admin\/seasons\/[^/]+\/rosters$/.test(path) && verb === "GET") {
    return ["manage_players", "manage_seasons"];
  }
  if (path.startsWith("/api/admin/seasons")) return ["manage_seasons"];

  if (path.includes("/timer") || path.includes("/events") || path.includes("/penalties") || path.includes("/ratings")) {
    return ["run_live_match", "manage_fixtures"];
  }
  if (path.startsWith("/api/admin/matches")) {
    if (verb === "GET") return ["manage_fixtures", "run_live_match"];
    return ["manage_fixtures"];
  }

  if (path.startsWith("/api/competitions") && verb !== "GET") return ["manage_league"];
  return null;
}

export function allowsCapabilities(input: {
  unrestricted: boolean;
  enabled: ReadonlySet<string>;
  required: string[] | null;
}): boolean {
  if (!input.required || input.required.length === 0) return true;
  if (input.unrestricted) return true;
  return input.required.some((capability) => input.enabled.has(capability));
}

export async function enforceTeamCapability(
  user: AuthUser,
  role: "captain" | "team_staff",
  capability: "team_lineup" | "team_highlights",
): Promise<boolean> {
  if (await userIsUnrestricted(user)) return true;
  return roleHasCapability(role, capability);
}

export async function userIsUnrestricted(user: AuthUser): Promise<boolean> {
  return isGlobalOwnerOrBootstrapAdmin(user);
}

export async function enforceAdminCapability(
  user: AuthUser,
  request: { method: string; url: string },
  reply: FastifyReply,
): Promise<boolean> {
  const required = capabilitiesForAdminRequest(request.method, request.url);
  if (!required) return true;
  if (await userIsUnrestricted(user)) return true;
  const memberships = await listMembershipsForUser(user.id);
  const enabled = await enabledCapabilitiesForRoles(memberships.map((item) => item.role));
  if (allowsCapabilities({ unrestricted: false, enabled, required })) return true;
  reply.code(403).send({ error: "Você não tem permissão para esta ação." });
  return false;
}

export async function enabledCapabilitiesForRoles(roles: MembershipRole[]): Promise<Set<string>> {
  const enabled = new Set<string>();
  const unique = [...new Set(roles.filter((role) => role !== "owner"))];
  for (const role of unique) {
    for (const capability of CAPABILITY_CATALOG) {
      if (await roleHasCapability(role, capability.id)) enabled.add(capability.id);
    }
  }
  return enabled;
}
