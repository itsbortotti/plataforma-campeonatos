import { describe, expect, it } from "vitest";
import { allowsCapabilities, capabilitiesForAdminRequest } from "./admin-access.js";

describe("permissões do admin", () => {
  it("liga cada área ao perfil que já existe", () => {
    expect(capabilitiesForAdminRequest("GET", "/api/admin/players?all=1")).toEqual(["manage_players"]);
    expect(capabilitiesForAdminRequest("POST", "/api/admin/players/abc/access-link")).toEqual([
      "manage_players",
    ]);
    expect(capabilitiesForAdminRequest("POST", "/api/admin/registrations/x/approve")).toEqual([
      "manage_players",
    ]);
    expect(capabilitiesForAdminRequest("POST", "/api/admin/teams")).toEqual(["manage_teams"]);
    expect(
      capabilitiesForAdminRequest("GET", "/api/admin/seasons/11111111-1111-4111-8111-111111111111/rosters"),
    ).toEqual(["manage_players", "manage_seasons"]);
    expect(capabilitiesForAdminRequest("GET", "/api/admin/audit")).toEqual(["view_audit"]);
    expect(capabilitiesForAdminRequest("PUT", "/api/admin/role-permissions/league_admin")).toEqual([
      "assign_roles",
    ]);
    expect(capabilitiesForAdminRequest("PATCH", "/api/admin/matches/1/timer")).toEqual([
      "run_live_match",
      "manage_fixtures",
    ]);
    expect(capabilitiesForAdminRequest("POST", "/api/admin/matches")).toEqual(["manage_fixtures"]);
    expect(capabilitiesForAdminRequest("POST", "/api/storage/match-thumbnail")).toEqual([
      "manage_fixtures",
    ]);
    expect(capabilitiesForAdminRequest("GET", "/api/admin/billing/overview")).toBeNull();
    expect(capabilitiesForAdminRequest("POST", "/api/competitions")).toEqual(["manage_league"]);
    expect(capabilitiesForAdminRequest("GET", "/api/competitions")).toBeNull();
  });

  it("não bloqueia o dono e respeita o toggle dos outros", () => {
    const required = ["manage_players"];
    expect(
      allowsCapabilities({ unrestricted: true, enabled: new Set(), required }),
    ).toBe(true);
    expect(
      allowsCapabilities({
        unrestricted: false,
        enabled: new Set(["manage_teams"]),
        required,
      }),
    ).toBe(false);
    expect(
      allowsCapabilities({
        unrestricted: false,
        enabled: new Set(["manage_players"]),
        required,
      }),
    ).toBe(true);
    expect(
      allowsCapabilities({ unrestricted: false, enabled: new Set(), required: null }),
    ).toBe(true);
  });
});
